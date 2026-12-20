package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealIngredient
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.fridgecheck.android.domain.model.MealSlot
import com.fridgecheck.android.domain.model.MealSource
import com.fridgecheck.android.domain.model.ShoppingSource
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import java.util.UUID
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

enum class CookableFilter(val label: String) {
    ALL("All"),
    READY("Ready to cook"),
    FEW_MISSING("Missing 1–2"),
    UNDER_30("Under 30 min"),
    EXPIRING("Use expiring"),
    PROTEIN("High protein"),
    VEGETARIAN("Vegetarian"),
}

data class MissingIngredient(
    val ingredient: MealIngredient,
    val have: Double,
    val missing: Double,
    val covered: Boolean,
)

data class CookableSuggestion(
    val meal: Meal,
    val coverage: Double,
    val missingCount: Int,
    val usesExpiring: Boolean,
)

data class PlanRequirement(
    val key: String,
    val name: String,
    val category: Category,
    val quantity: Double,
    val uncertain: Boolean,
    val contributions: List<String>,
)

data class Deduction(
    val itemId: String,
    val itemName: String,
    val amount: Double,
    val newQuantity: Double,
)

data class CookPlan(
    val deductions: List<Deduction>,
    val skipped: List<MealIngredient>,
)

/**
 * Pure meal & weekly planner logic matching mobile/src/domain/meals.ts and planner.ts.
 */
object MealPlannerLogic {
    val dayLabels = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

    val dietaryTags = listOf(
        "vegetarian",
        "vegan",
        "gluten-free",
        "dairy-free",
        "nut-free",
        "high-protein",
        "low-carb",
        "pescatarian",
        "halal",
        "kosher",
    )

    val mealCatalog: List<Meal> = listOf(
        Meal(
            id = "meal-stir-fry",
            name = "Chicken Stir-Fry",
            servings = 4,
            prepMinutes = 25,
            description = "Quick weeknight stir-fry with crisp broccoli, peppers, and savory soy glaze.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Chicken Breast", Category.MEAT, 1.0),
                MealIngredient("Broccoli", Category.PRODUCE, 1.0),
                MealIngredient("Bell Peppers", Category.PRODUCE, 2.0),
                MealIngredient("Soy Sauce", Category.CONDIMENTS, 1.0),
                MealIngredient("Jasmine Rice", Category.PANTRY, 1.0),
                MealIngredient("Garlic", Category.PRODUCE, 3.0),
            ),
            instructions = listOf(
                "Cook jasmine rice according to package directions.",
                "Slice chicken breast, broccoli florets, and bell peppers into bite-sized pieces.",
                "Sear chicken in a hot skillet until golden, then add garlic and vegetables.",
                "Toss with soy sauce for 2 minutes until crisp-tender and serve over rice.",
            ),
        ),
        Meal(
            id = "meal-pasta",
            name = "Creamy Tomato Pasta",
            servings = 4,
            prepMinutes = 30,
            description = "Velvety crushed tomato and cream sauce finished with parmesan and basil.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Penne Pasta", Category.PANTRY, 1.0),
                MealIngredient("Crushed Tomatoes", Category.PANTRY, 2.0),
                MealIngredient("Heavy Cream", Category.DAIRY, 1.0),
                MealIngredient("Parmesan", Category.DAIRY, 1.0),
                MealIngredient("Garlic", Category.PRODUCE, 3.0),
                MealIngredient("Fresh Basil", Category.PRODUCE, 1.0),
            ),
            instructions = listOf(
                "Boil penne pasta in salted water until al dente.",
                "Saute minced garlic until fragrant, add crushed tomatoes, and simmer 10 minutes.",
                "Stir in heavy cream and parmesan until glossy, toss with pasta, and top with basil.",
            ),
        ),
        Meal(
            id = "meal-tacos",
            name = "Salmon Tacos",
            servings = 3,
            prepMinutes = 20,
            description = "Pan-seared salmon tucked into warm tortillas with creamy avocado and lime.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Salmon Fillet", Category.MEAT, 2.0),
                MealIngredient("Tortillas", Category.BAKERY, 1.0),
                MealIngredient("Avocados", Category.PRODUCE, 2.0),
                MealIngredient("Lime", Category.PRODUCE, 2.0),
                MealIngredient("Greek Yogurt", Category.DAIRY, 1.0),
            ),
            instructions = listOf(
                "Season salmon fillets and sear 3–4 minutes per side until flaky.",
                "Warm tortillas and mash avocados with fresh lime juice.",
                "Flake salmon into tortillas and drizzle with lime-infused Greek yogurt.",
            ),
        ),
        Meal(
            id = "meal-omelette",
            name = "Garden Omelette",
            servings = 2,
            prepMinutes = 15,
            description = "Fluffy folded omelette packed with spinach, ripe tomatoes, and melted cheddar.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Eggs", Category.DAIRY, 6.0),
                MealIngredient("Spinach", Category.PRODUCE, 1.0),
                MealIngredient("Cheddar Cheese", Category.DAIRY, 1.0),
                MealIngredient("Tomatoes", Category.PRODUCE, 2.0),
                MealIngredient("Butter", Category.DAIRY, 1.0),
            ),
            instructions = listOf(
                "Whisk eggs with a pinch of salt and melt butter in a nonstick pan.",
                "Wilt spinach and diced tomatoes briefly, then pour in eggs.",
                "Sprinkle cheddar cheese over one half, fold gently, and serve hot.",
            ),
        ),
        Meal(
            id = "meal-curry",
            name = "Coconut Chickpea Curry",
            servings = 4,
            prepMinutes = 35,
            description = "Rich, plant-based coconut curry simmered with chickpeas and baby spinach.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Chickpeas", Category.PANTRY, 2.0),
                MealIngredient("Coconut Milk", Category.PANTRY, 1.0),
                MealIngredient("Jasmine Rice", Category.PANTRY, 1.0),
                MealIngredient("Spinach", Category.PRODUCE, 1.0),
                MealIngredient("Curry Paste", Category.CONDIMENTS, 1.0),
                MealIngredient("Onion", Category.PRODUCE, 1.0),
            ),
            instructions = listOf(
                "Cook diced onion until soft, then bloom curry paste for 1 minute.",
                "Pour in coconut milk and drained chickpeas; simmer 15 minutes.",
                "Fold in fresh spinach until wilted and serve over warm jasmine rice.",
            ),
        ),
        Meal(
            id = "meal-salad",
            name = "Caesar Salad",
            servings = 2,
            prepMinutes = 15,
            description = "Crisp romaine with seared chicken breast, shaved parmesan, and sourdough croutons.",
            source = MealSource.CATALOG,
            ingredients = listOf(
                MealIngredient("Romaine Lettuce", Category.PRODUCE, 1.0),
                MealIngredient("Parmesan", Category.DAIRY, 1.0),
                MealIngredient("Sourdough Bread", Category.BAKERY, 1.0),
                MealIngredient("Chicken Breast", Category.MEAT, 1.0),
                MealIngredient("Caesar Dressing", Category.CONDIMENTS, 1.0),
            ),
            instructions = listOf(
                "Cube sourdough bread and toast until crisp; grill and slice chicken breast.",
                "Toss chopped romaine with Caesar dressing, parmesan, croutons, and chicken.",
            ),
        ),
    )

    fun scaleMeal(meal: Meal, servings: Int): Meal {
        val safeServings = max(1, servings)
        val ratio = safeServings.toDouble() / max(1, meal.servings).toDouble()
        return meal.copy(
            servings = safeServings,
            ingredients = meal.ingredients.map { ing ->
                val scaled = max(0.5, round(ing.quantity * ratio * 2.0) / 2.0)
                ing.copy(quantity = scaled)
            },
        )
    }

    fun compareMealToInventory(
        meal: Meal,
        inventory: List<InventoryItem>,
    ): List<MissingIngredient> = meal.ingredients.map { ing ->
        val matched = InventoryLogic.matchInventory(inventory, ing.name)
        val have = matched.sumOf { max(0.0, it.quantity) }
        val missing = max(0.0, ing.quantity - have)
        MissingIngredient(
            ingredient = ing,
            have = have,
            missing = missing,
            covered = missing == 0.0,
        )
    }

    fun mealTotalMinutes(meal: Meal): Int = meal.prepMinutes + meal.cookMinutes

    fun isVegetarian(meal: Meal): Boolean =
        meal.ingredients.none { it.category == Category.MEAT }

    fun isHighProtein(meal: Meal): Boolean {
        val proteinCount = meal.ingredients.count {
            it.category == Category.MEAT || it.category == Category.DAIRY
        }
        return proteinCount >= 2 || meal.ingredients.any { it.category == Category.MEAT }
    }

    fun rankCookable(
        meals: List<Meal>,
        inventory: List<InventoryItem>,
        dietaryPrefs: DietaryPrefs? = null,
        filter: CookableFilter = CookableFilter.ALL,
        now: Instant = Instant.now(),
    ): List<CookableSuggestion> {
        val usable = inventory.filter { item ->
            item.quantity > 0.0 && (InventoryLogic.daysUntilExpiry(item.expiresAt, now) ?: 0) >= 0
        }
        val requireVeg = dietaryPrefs?.tags?.any {
            it.equals("vegetarian", ignoreCase = true) || it.equals("vegan", ignoreCase = true)
        } == true
        val maxMin = dietaryPrefs?.maxMinutes

        var ranked = meals.mapNotNull { meal ->
            val required = meal.ingredients.filter { !it.optional }
            if (required.isEmpty()) return@mapNotNull null
            val missing = required.count { ing ->
                InventoryLogic.matchInventory(usable, ing.name).none { it.quantity > 0.0 }
            }
            val coverage = (required.size - missing).toDouble() / required.size.toDouble()
            val usesExpiring = meal.ingredients.any { ing ->
                InventoryLogic.matchInventory(usable, ing.name).any { item ->
                    val d = InventoryLogic.daysUntilExpiry(item.expiresAt, now)
                    d != null && d in 0..3
                }
            }
            CookableSuggestion(meal, coverage, missing, usesExpiring)
        }

        if (requireVeg) ranked = ranked.filter { isVegetarian(it.meal) }
        if (maxMin != null && maxMin > 0) {
            ranked = ranked.filter { mealTotalMinutes(it.meal) <= maxMin + 15 }
        }

        ranked = when (filter) {
            CookableFilter.ALL -> ranked
            CookableFilter.READY -> ranked.filter { it.missingCount == 0 }
            CookableFilter.FEW_MISSING -> ranked.filter { it.missingCount in 1..2 }
            CookableFilter.UNDER_30 -> ranked.filter { mealTotalMinutes(it.meal) <= 30 }
            CookableFilter.EXPIRING -> ranked.filter { it.usesExpiring }
            CookableFilter.PROTEIN -> ranked.filter { isHighProtein(it.meal) }
            CookableFilter.VEGETARIAN -> ranked.filter { isVegetarian(it.meal) }
        }

        return ranked.sortedWith(
            compareByDescending<CookableSuggestion> { it.coverage }
                .thenBy { it.missingCount }
                .thenByDescending { it.usesExpiring },
        )
    }

    fun weekStartMonday(date: LocalDate = LocalDate.now()): String =
        date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).toString()

    fun shiftWeek(weekStartIso: String, weeks: Int): String =
        LocalDate.parse(weekStartIso).plusWeeks(weeks.toLong()).toString()

    fun formatTime12h(hhmm: String): String {
        val parts = hhmm.split(":")
        val h = (parts.getOrNull(0)?.toIntOrNull() ?: 0).coerceIn(0, 23)
        val m = (parts.getOrNull(1)?.toIntOrNull() ?: 0).coerceIn(0, 59)
        val suffix = if (h >= 12) "PM" else "AM"
        val h12 = if (h % 12 == 0) 12 else h % 12
        return "$h12:${m.toString().padStart(2, '0')} $suffix"
    }

    fun upsertPlanEntry(
        plan: MealPlan,
        day: Int,
        slot: MealSlot,
        meal: Meal,
        servings: Int = meal.servings,
        time: String? = null,
        genId: () -> String = { UUID.randomUUID().toString() },
        nowIso: () -> String = { Instant.now().toString() },
    ): MealPlan {
        val existing = if (slot != MealSlot.SNACK) {
            plan.entries.firstOrNull { it.day == day && it.slot == slot }
        } else {
            null
        }
        val updatedEntries = if (existing != null) {
            plan.entries.map {
                if (it.id == existing.id) {
                    it.copy(meal = meal, servings = max(1, servings), time = time ?: it.time, cookedAt = null)
                } else {
                    it
                }
            }
        } else {
            plan.entries + MealPlanEntry(
                id = genId(),
                day = day,
                slot = slot,
                time = time ?: slot.defaultTime,
                meal = meal,
                servings = max(1, servings),
            )
        }
        return plan.copy(entries = updatedEntries, updatedAt = nowIso())
    }

    /**
     * Aggregates all uncooked plan entries FIRST, so inventory is subtracted once.
     */
    fun planRequirements(plan: MealPlan): List<PlanRequirement> {
        val map = LinkedHashMap<String, PlanRequirement>()
        for (entry in plan.entries) {
            if (entry.cookedAt != null) continue
            val scaled = scaleMeal(entry.meal, entry.servings)
            val dayLabel = dayLabels.getOrElse(entry.day) { "Day ${entry.day + 1}" }
            val contribution = "${entry.meal.name} ($dayLabel ${entry.slot.apiValue})"
            for (ing in scaled.ingredients) {
                if (ing.optional) continue
                val key = IngredientNormalizer.normalizeIngredient(ing.name)
                val current = map[key]
                if (current != null) {
                    map[key] = current.copy(
                        quantity = current.quantity + ing.quantity,
                        uncertain = current.uncertain || ing.uncertain,
                        contributions = (current.contributions + contribution).distinct(),
                    )
                } else {
                    map[key] = PlanRequirement(
                        key = key,
                        name = ing.name,
                        category = ing.category,
                        quantity = ing.quantity,
                        uncertain = ing.uncertain,
                        contributions = listOf(contribution),
                    )
                }
            }
        }
        return map.values.toList()
    }

    fun generatePlanList(
        plan: MealPlan,
        inventory: List<InventoryItem>,
        restock: List<RestockSuggestion>,
        manualKeys: Set<String> = emptySet(),
    ): List<ShoppingDraft> {
        val drafts = mutableListOf<ShoppingDraft>()
        val emitted = mutableSetOf<String>()

        for (req in planRequirements(plan)) {
            val have = InventoryLogic.matchInventory(inventory, req.name).sumOf { max(0.0, it.quantity) }
            val missing = max(0.0, req.quantity - have)
            if (missing <= 0.0) continue
            emitted.add(req.key)
            drafts.add(
                ShoppingDraft(
                    name = req.name,
                    category = req.category,
                    quantity = IngredientNormalizer.displayQty(missing),
                    source = ShoppingSource.MEAL,
                    reason = if (req.uncertain) {
                        "Confirm amount · ${req.contributions.joinToString(", ")}"
                    } else {
                        req.contributions.joinToString(", ")
                    },
                    contributions = req.contributions,
                ),
            )
        }

        for (rec in restock) {
            val key = IngredientNormalizer.normalizeIngredient(rec.name)
            if (key in emitted || key in manualKeys) continue
            emitted.add(key)
            drafts.add(
                ShoppingDraft(
                    name = rec.name,
                    category = rec.category,
                    quantity = rec.quantity,
                    source = ShoppingSource.RESTOCK,
                    reason = rec.reason,
                ),
            )
        }

        return drafts
    }

    fun planDeductions(
        entry: MealPlanEntry,
        inventory: List<InventoryItem>,
    ): CookPlan {
        val scaled = scaleMeal(entry.meal, entry.servings)
        val deductions = mutableListOf<Deduction>()
        val skipped = mutableListOf<MealIngredient>()

        for (ing in scaled.ingredients) {
            if (ing.optional) continue
            val matches = InventoryLogic.matchInventory(inventory, ing.name).filter { it.quantity > 0.0 }
            var remaining = ing.quantity
            var used = false
            for (item in matches) {
                if (remaining <= 0.0) break
                val amount = min(remaining, item.quantity)
                if (amount <= 0.0) continue
                deductions.add(
                    Deduction(
                        itemId = item.id,
                        itemName = item.name,
                        amount = amount,
                        newQuantity = max(0.0, item.quantity - amount),
                    ),
                )
                remaining -= amount
                used = true
            }
            if (!used) skipped.add(ing)
        }
        return CookPlan(deductions = deductions, skipped = skipped)
    }
}
