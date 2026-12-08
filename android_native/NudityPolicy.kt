package se.kutija.ripple

object NudityPolicy {
    // Official NudeNet v3 label order. Only explicit exposed intimate areas.
    // No penalty for ordinary skin, faces, feet, bellies or male chests.
    private val explicit = intArrayOf(2, 3, 4, 6, 14)

    fun maxExplicitScore(rows: List<FloatArray>, validWidth: Float, validHeight: Float): Float {
        require(rows.size == 22 && rows.all { it.size == 2100 })
        var maxScore = 0f
        for (i in 0 until 2100) {
            val x = rows[0][i]
            val y = rows[1][i]
            val w = rows[2][i]
            val h = rows[3][i]
            if (w <= 0f || h <= 0f || x < 0f || y < 0f ||
                x >= validWidth || y >= validHeight) continue
            // Use the winning class per candidate; ignore non-explicit classes.
            var best = 0
            for (c in 1 until 18) if (rows[4+c][i] > rows[4+best][i]) best = c
            val confidence = rows[4+best][i]
            require(confidence in 0f..1f)
            if (best in explicit && confidence > maxScore) maxScore = confidence
        }
        return maxScore
    }
}
