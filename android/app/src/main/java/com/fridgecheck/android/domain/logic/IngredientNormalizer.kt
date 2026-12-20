package com.fridgecheck.android.domain.logic

/**
 * Conservative ingredient normalization matching mobile/src/domain/personalization.ts.
 */
object IngredientNormalizer {
    private val singularExceptions = setOf(
        "asparagus",
        "couscous",
        "hummus",
        "molasses",
    )

    private val keepEndingRegex = Regex("(ss|us|is)$")
    private val iesRegex = Regex("ies$")
    private val oesRegex = Regex("oes$")
    private val esRegex = Regex("(ses|xes|zes|ches|shes)$")

    fun normalizeName(name: String): String =
        name.trim().lowercase().replace(Regex("\\s+"), " ")

    fun normalizeIngredient(name: String): String {
        val base = normalizeName(name)
        if (base.isEmpty()) return ""
        val words = base.split(" ").toMutableList()
        words[words.lastIndex] = singularize(words.last())
        return words.joinToString(" ")
    }

    fun singularize(word: String): String {
        if (word.length <= 2 || word in singularExceptions) return word
        if (keepEndingRegex.containsMatchIn(word)) return word
        if (iesRegex.containsMatchIn(word)) return word.dropLast(3) + "y"
        if (oesRegex.containsMatchIn(word)) return word.dropLast(2)
        if (esRegex.containsMatchIn(word)) return word.dropLast(2)
        if (word.endsWith("s")) return word.dropLast(1)
        return word
    }

    fun displayQty(n: Double): Double {
        val roundedQuarter = kotlin.math.round(n * 4.0) / 4.0
        return if (roundedQuarter % 1.0 == 0.0) {
            roundedQuarter
        } else {
            kotlin.math.round(n * 10.0) / 10.0
        }
    }

    fun formatQty(n: Double): String {
        val d = displayQty(n)
        return if (d % 1.0 == 0.0) d.toInt().toString() else d.toString()
    }
}
