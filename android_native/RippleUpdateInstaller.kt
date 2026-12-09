package se.kutija.ripple

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.net.URI
import javax.net.ssl.HttpsURLConnection
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class RippleUpdateFileProvider : FileProvider()

@Suppress("DEPRECATION")
class RippleUpdateInstaller(private val activity: Activity, messenger: BinaryMessenger) {
    private val channel = MethodChannel(messenger, "se.kutija.ripple/update")
    private val worker = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private val cancelled = AtomicBoolean(false)
    @Volatile private var received = 0L
    @Volatile private var closed = false
    private val dir get() = File(activity.cacheDir, "ripple_updates")
    private val apk get() = File(dir, "ripple-update.apk")
    private val partial get() = File(dir, "ripple-update.part")
    private val allowedHosts = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com")
    private val offsets = mapOf("Ripple-armeabi-v7a.apk" to 1000L, "Ripple-arm64-v8a.apk" to 2000L, "Ripple-x86_64.apk" to 4000L)
    private data class Spec(val tag: String,val name: String,val size: Long,val hash: String,val build: Long,val version: String)

    init {
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "device" -> result.success(mapOf("abis" to Build.SUPPORTED_ABIS.toList(), "versionCode" to code(installed())))
                "canInstall" -> result.success(canInstall())
                "progress" -> result.success(mapOf("received" to received))
                "cancel" -> { cancelled.set(true); result.success(null) }
                "download", "install" -> {
                    val spec = try { parse(call.arguments as? Map<*, *> ?: error("Invalid update metadata")) }
                    catch (e: Exception) { result.error("INVALID_UPDATE", "Invalid update metadata.", null); return@setMethodCallHandler }
                    if (closed || !busy.compareAndSet(false,true)) { result.error("BUSY", "An update is already in progress.", null); return@setMethodCallHandler }
                    cancelled.set(false)
                    val downloading = call.method == "download"
                    if (downloading) received = 0
                    worker.execute {
                        try {
                            if (downloading) download(spec)
                            else verify(apk,spec)
                            if (closed) return@execute
                            activity.runOnUiThread {
                                busy.set(false)
                                if (closed || activity.isFinishing || activity.isDestroyed) { result.error("CLOSED","Update screen closed. Try again.",null); return@runOnUiThread }
                                try {
                                    if (downloading) result.success(null)
                                    else result.success(launchInstaller())
                                } catch (e: Exception) { result.error("INSTALL_FAILED","Could not open the Android installer. Try again.",null) }
                            }
                        } catch (e: Exception) {
                            if (downloading) partial.delete()
                            if (closed) return@execute
                            activity.runOnUiThread {
                                busy.set(false)
                                result.error("UPDATE_FAILED", if (cancelled.get()) "Download cancelled." else (e.message ?: "Update verification failed."), null)
                            }
                        }
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun parse(a: Map<*, *>): Spec {
        val tag = a["tag"] as? String ?: error("Missing tag")
        val m = Regex("^v(\\d+)\\.(\\d+)\\.(\\d+)-appwrite-beta\\.(\\d+)$").matchEntire(tag) ?: error("Invalid tag")
        val name = a["name"] as? String ?: error("Missing APK")
        require(name in offsets && Build.SUPPORTED_ABIS.contains(name.removePrefix("Ripple-").removeSuffix(".apk")))
        val size = (a["size"] as? Number)?.toLong() ?: error("Missing size")
        require(size in 1..157286400L)
        val digest = a["digest"] as? String ?: error("Missing checksum")
        require(Regex("^sha256:[a-f0-9]{64}$").matches(digest))
        val version = m.groupValues.subList(1,4).joinToString(".")
        val build = m.groupValues[4].toLong()
        require(a["version"] == version && (a["build"] as? Number)?.toLong() == build && build > 0)
        return Spec(tag,name,size,digest.removePrefix("sha256:"),build,version)
    }

    private fun installed(): PackageInfo = activity.packageManager.getPackageInfo(activity.packageName,flags())
    private fun flags(): Int = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    private fun code(p: PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()
    private fun signatures(p: PackageInfo): Set<List<Byte>> =
        (if (Build.VERSION.SDK_INT >= 28) p.signingInfo?.apkContentsSigners else p.signatures)?.map { it.toByteArray().toList() }?.toSet() ?: emptySet()

    private fun checkCancelled() { if (cancelled.get() || closed) error("Download cancelled.") }
    private fun hash(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use { input ->
            val buf = ByteArray(65536)
            while (true) { checkCancelled(); val n = input.read(buf); if (n < 0) break; md.update(buf,0,n) }
        }
        return md.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
    }
    private fun verify(file: File,s: Spec) {
        require(file.isFile && file.length() == s.size) { "Incomplete update file. Download again." }
        require(hash(file) == s.hash) { "Update checksum did not match. Download again." }
        val pm = activity.packageManager
        val candidate = pm.getPackageArchiveInfo(file.absolutePath,flags()) ?: error("Invalid APK.")
        val current = installed()
        require(candidate.packageName == activity.packageName) { "APK is not Ripple." }
        val signer = signatures(current)
        require(signer.isNotEmpty() && signer == signatures(candidate)) { "APK signing key does not match your installed Ripple." }
        val versionCode = code(candidate)
        require(candidate.versionName == s.version && (versionCode == s.build || versionCode == s.build + offsets.getValue(s.name)) && versionCode > code(current)) { "APK is not a newer compatible Ripple version." }
    }
    private fun connect(start: URI): HttpsURLConnection {
        var uri = start
        repeat(6) {
            checkCancelled()
            require(uri.scheme == "https" && uri.host in allowedHosts && uri.userInfo == null && (uri.port == -1 || uri.port == 443)) { "Unsafe download redirect." }
            val connection = uri.toURL().openConnection() as HttpsURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            connection.setRequestProperty("User-Agent","Ripple-Android-Updater")
            connection.setRequestProperty("Accept-Encoding","identity")
            val status = try { connection.responseCode } catch (e: Exception) { connection.disconnect(); throw e }
            if (status in setOf(301,302,303,307,308)) {
                val next = connection.getHeaderField("Location"); connection.disconnect()
                require(!next.isNullOrBlank()) { "Invalid download redirect." }
                uri = uri.resolve(next)
            } else {
                if (status != 200) { connection.disconnect(); error("Download unavailable (HTTP $status).") }
                return connection
            }
        }
        error("Too many download redirects.")
    }
    private fun download(s: Spec) {
        require(dir.isDirectory || dir.mkdirs()) { "Could not create update folder." }
        partial.delete()
        // Keep a previously verified download if permission or installer was cancelled.
        if (apk.isFile) {
            try { verify(apk,s); received=s.size; return } catch (e: Exception) { checkCancelled(); apk.delete() }
        }
        val conn = connect(URI("https://github.com/tdavor/Ripple/releases/download/${s.tag}/${s.name}"))
        try {
            val length = conn.getHeaderField("Content-Length")?.toLongOrNull()
            require(length == null || length == s.size) { "Unexpected APK download size." }
            conn.inputStream.buffered().use { input ->
                partial.outputStream().buffered().use { output ->
                    val buf = ByteArray(65536)
                    while (true) {
                        checkCancelled()
                        val n = input.read(buf); if (n < 0) break
                        require(received+n <= s.size) { "Update exceeds expected size." }
                        output.write(buf,0,n); received += n
                    }
                }
            }
        } finally { conn.disconnect() }
        checkCancelled()
        // PackageManager expects an APK filename; only the completed file is
        // ever exposed by FileProvider, and only after the checksum/signature checks.
        require(received == s.size && partial.renameTo(apk)) { "Incomplete update file." }
        try { verify(apk,s) } catch (e: Exception) { apk.delete(); throw e }
    }
    private fun canInstall(): Boolean = Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()
    private fun launchInstaller(): String {
        if (!canInstall()) {
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:${activity.packageName}")))
            return "permission"
        }
        val uri = FileProvider.getUriForFile(activity,activity.packageName+".ripple_updates",apk)
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri("Ripple update",uri)
        activity.startActivity(intent)
        return "launched"
    }
    fun close() {
        closed=true; cancelled.set(true); channel.setMethodCallHandler(null); worker.shutdown()
    }
}
