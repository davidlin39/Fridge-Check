package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.domain.model.Category

data class SubstitutionSuggestion(
    val original: String,
    val replacement: String,
    val category: Category,
    val ratioNote: String,
    val flavorNote: String,
)

/**
 * Offline intelligent grocery substitution engine mirroring mobile/src/data/substitutions.ts.
 */
object SubstitutionEngine {
    private val rules: List<SubstitutionSuggestion> = listOf(
        SubstitutionSuggestion("heavy cream", "Coconut Cream or Half-and-Half + Butter", Category.DAIRY, "1:1 by volume", "Slightly sweeter or lighter"),
        SubstitutionSuggestion("whole milk", "Oat Milk or 2% Milk", Category.DAIRY, "1:1 by volume", "Neutral to slightly creamy"),
        SubstitutionSuggestion("greek yogurt", "Sour Cream or Plain Yogurt", Category.DAIRY, "1:1 by volume", "Similar tang and creaminess"),
        SubstitutionSuggestion("butter", "Olive Oil or Avocado Oil", Category.DAIRY, "3/4 the amount", "Less rich, dairy-free"),
        SubstitutionSuggestion("cheddar cheese", "Monterey Jack or Colby Cheese", Category.DAIRY, "1:1 by weight", "Milder melt"),
        SubstitutionSuggestion("parmesan", "Pecorino Romano or Nutritional Yeast", Category.DAIRY, "1:1", "Sharper or nutty umami"),
        SubstitutionSuggestion("spinach", "Baby Kale or Arugula", Category.PRODUCE, "1:1 by volume", "Sturdier or peppery"),
        SubstitutionSuggestion("lime", "Lemon", Category.PRODUCE, "1:1", "Slightly less floral acidity"),
        SubstitutionSuggestion("bell pepper", "Poblano or Zucchini", Category.PRODUCE, "1:1", "Milder crunch or gentle heat"),
        SubstitutionSuggestion("garlic", "Garlic Powder or Shallots", Category.PRODUCE, "1/8 tsp powder per clove", "Milder roasted aroma"),
        SubstitutionSuggestion("chicken breast", "Chicken Thighs or Firm Tofu", Category.MEAT, "1:1 by weight", "Juicier or plant-based"),
        SubstitutionSuggestion("salmon fillet", "Trout or Cod Fillet", Category.MEAT, "1:1 by weight", "Lighter flake"),
        SubstitutionSuggestion("soy sauce", "Tamari or Coconut Aminos", Category.CONDIMENTS, "1:1", "Gluten-free; aminos slightly sweeter"),
        SubstitutionSuggestion("jasmine rice", "Basmati Rice or Quinoa", Category.PANTRY, "1:1 dry volume", "Fluffier or nuttier"),
        SubstitutionSuggestion("penne pasta", "Rigatoni or Fusilli", Category.PANTRY, "1:1 by weight", "Holds sauce similarly"),
        SubstitutionSuggestion("sourdough bread", "Ciabatta or Baguette", Category.BAKERY, "1:1", "Less tangy, crisp crust"),
    )

    fun suggestionsFor(itemName: String): List<SubstitutionSuggestion> {
        val key = IngredientNormalizer.normalizeIngredient(itemName)
        return rules.filter { rule ->
            val ruleKey = IngredientNormalizer.normalizeIngredient(rule.original)
            ruleKey == key || key.contains(ruleKey) || ruleKey.contains(key)
        }
    }
}
