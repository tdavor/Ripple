package se.kutija.ripple

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToInt

class MainActivity : FlutterActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private var detector: OrtSession? = null
    private val env by lazy { OrtEnvironment.getEnvironment() }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "se.kutija.ripple/nudenet")
            .setMethodCallHandler { call, result ->
                if (call.method != "scan") { result.notImplemented(); return@setMethodCallHandler }
                val bytes = call.arguments as? ByteArray
                if (bytes == null || bytes.isEmpty() || bytes.size > 180000) {
                    result.error("INVALID_IMAGE", "Invalid image", null); return@setMethodCallHandler
                }
                worker.execute {
                    try {
                        val score = scan(bytes)
                        runOnUiThread { result.success(score.toDouble()) }
                    } catch (e: Exception) {
                        runOnUiThread { result.error("SCAN_FAILED", "Photo safety check unavailable", null) }
                    } catch (e: LinkageError) {
                        runOnUiThread { result.error("SCAN_FAILED", "Photo safety check unavailable", null) }
                    }
                }
            }
    }

    private fun session(): OrtSession {
        detector?.let { return it }
        val model = assets.open("nudenet/320n.onnx").use { it.readBytes() }
        val options = OrtSession.SessionOptions()
        try {
            options.setIntraOpNumThreads(2)
            return env.createSession(model, options).also { detector = it }
        } finally { options.close() }
    }

    private fun scan(bytes: ByteArray): Float {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        require(bounds.outWidth > 0 && bounds.outHeight > 0 &&
            bounds.outWidth.toLong() * bounds.outHeight <= 4_000_000L)
        val original = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            ?: error("Invalid image")
        val n = 320
        val padded = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888)
        try {
            // Match the source 320n model: top-left aligned, black padding,
            // aspect ratio preserved, normalized RGB in NCHW order.
            val scale = n.toFloat() / max(original.width, original.height)
            val w = (original.width * scale).roundToInt().coerceIn(1, n)
            val h = (original.height * scale).roundToInt().coerceIn(1, n)
            Canvas(padded).apply {
                drawColor(Color.BLACK)
                drawBitmap(original, null, Rect(0, 0, w, h), Paint(Paint.FILTER_BITMAP_FLAG))
            }
            val pixels = IntArray(n*n)
            padded.getPixels(pixels, 0, n, 0, 0, n, n)
            val data = FloatArray(3*n*n)
            for (i in pixels.indices) {
                val p = pixels[i]
                data[i] = Color.red(p)/255f
                data[n*n+i] = Color.green(p)/255f
                data[2*n*n+i] = Color.blue(p)/255f
            }
            val s = session()
            OnnxTensor.createTensor(env, FloatBuffer.wrap(data), longArrayOf(1,3,320,320)).use { tensor ->
                s.run(mapOf(s.inputNames.single() to tensor)).use { output ->
                    val batch = output[0].value as? Array<*> ?: error("Unexpected output")
                    require(batch.size == 1)
                    val rows = batch[0] as? Array<*> ?: error("Unexpected output")
                    require(rows.size == 22)
                    val scores = rows.map { it as? FloatArray ?: error("Invalid tensor") }
                    require(scores.all { it.size == 2100 && it.all { v -> v.isFinite() } })
                    return NudityPolicy.maxExplicitScore(scores, w.toFloat(), h.toFloat())
                }
            }
        } finally { padded.recycle(); original.recycle() }
    }

    override fun onDestroy() {
        worker.execute { detector?.close(); detector = null }
        worker.shutdown()
        super.onDestroy()
    }
}
