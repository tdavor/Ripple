package se.kutija.ripple

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.nio.FloatBuffer
import java.util.concurrent.Executors

class MainActivity : FlutterActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private var detector: OrtSession? = null
    private var updateInstaller: RippleUpdateInstaller? = null
    private val env by lazy { OrtEnvironment.getEnvironment() }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        updateInstaller = RippleUpdateInstaller(this, flutterEngine.dartExecutor.binaryMessenger)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "se.kutija.ripple/image_safety")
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
        val model = assets.open("image_safety/image-safety-classifier-xs.onnx").use { it.readBytes() }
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
        // Official ONNX preprocessing: RGB, bilinear resize to 224x224,
        // float32 NCHW in 0..255. Normalization and softmax are in the graph.
        val n = 224
        val resized = Bitmap.createScaledBitmap(original, n, n, true)
        try {
            val pixels = IntArray(n*n)
            resized.getPixels(pixels, 0, n, 0, 0, n, n)
            val data = FloatArray(3*n*n)
            for (i in pixels.indices) {
                val p = pixels[i]
                data[i] = Color.red(p).toFloat()
                data[n*n+i] = Color.green(p).toFloat()
                data[2*n*n+i] = Color.blue(p).toFloat()
            }
            val s = session()
            require(s.inputNames.single() == "image")
            OnnxTensor.createTensor(env, FloatBuffer.wrap(data), longArrayOf(1,3,224,224)).use { tensor ->
                s.run(mapOf("image" to tensor)).use { output ->
                    val batch = output[0].value as? Array<*> ?: error("Unexpected output")
                    require(batch.size == 1)
                    val scores = batch[0] as? FloatArray ?: error("Invalid tensor")
                    return ImageSafetyPolicy.unsafeScore(scores)
                }
            }
        } finally {
            if (resized !== original) resized.recycle()
            original.recycle()
        }
    }

    override fun onDestroy() {
        updateInstaller?.close()
        worker.execute { detector?.close(); detector = null }
        worker.shutdown()
        super.onDestroy()
    }
}
