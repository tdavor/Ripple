package se.kutija.ripple

object ImageSafetyPolicy {
    // Official output order: NSFL, NSFW, SFW. Sum of unsafe class
    // scores is a screening signal, not a calibrated probability.
    fun unsafeScore(scores: FloatArray): Float {
        require(scores.size == 3 && scores.all { it.isFinite() && it in 0f..1f })
        require(kotlin.math.abs(scores.sum() - 1f) < 0.01f)
        return (scores[0] + scores[1]).coerceIn(0f, 1f)
    }
}
