package com.fridgecheck.android

import com.fridgecheck.android.domain.logic.CookableFilter
import com.fridgecheck.android.domain.logic.IngredientNormalizer
import com.fridgecheck.android.domain.logic.InventoryLogic
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.logic.ShoppingListLogic
import com.fridgecheck.android.domain.logic.SubstitutionEngine
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealSlot
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StockStatus
import com.fridgecheck.android.domain.model.StorageLocation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.temporal.ChronoUnit

class DomainLogicTest {

    @Test
    fun ingredientNormalizer_singularizesLastWordConservatively() {
        assertEquals("egg", IngredientNormalizer.normalizeIngredient("Eggs"))
        assertEquals("chicken breast", IngredientNormalizer.normalizeIngredient("  Chicken   Breasts "))
        assertEquals("tomato", IngredientNormalizer.normalizeIngredient("Tomatoes"))
        assertEquals("berry", IngredientNormalizer.normalizeIngredient("Berries"))
        assertEquals("hummus", IngredientNormalizer.normalizeIngredient("Hummus"))
        assertEquals("almond milk", IngredientNormalizer.normalizeIngredient("Almond Milk"))
    }

    @Test
    fun inventoryLogic_computesStockStatusAndExpiringSoon() {
        val now = Instant.parse("2026-12-20T12:00:00Z")
        val items = listOf(
            InventoryItem("1", "Spinach", Category.PRODUCE, 1.0, 1.0, StorageLocation.FRIDGE, true, now.plus(1, ChronoUnit.DAYS).toString(), now.toString()),
            InventoryItem("2", "Milk", Category.DAIRY, 0.0, 1.0, StorageLocation.FRIDGE, true, now.plus(1, ChronoUnit.DAYS).toString(), now.toString()),
            InventoryItem("3", "Yogurt", Category.DAIRY, 2.0, 1.0, StorageLocation.FRIDGE, false, now.minus(1, ChronoUnit.DAYS).toString(), now.toString()),
            InventoryItem("4", "Rice", Category.PANTRY, 3.0, 1.0, StorageLocation.PANTRY, true, now.plus(30, ChronoUnit.DAYS).toString(), now.toString()),
        )

        assertEquals(StockStatus.LOW, InventoryLogic.stockStatus(items[0]))
        assertEquals(StockStatus.OUT, InventoryLogic.stockStatus(items[1]))
        assertEquals(StockStatus.IN_STOCK, InventoryLogic.stockStatus(items[2]))

        val expiring = InventoryLogic.expiringSoon(items, withinDays = 4, now = now)
        // Expired Yogurt (-1d) first, then Spinach (+1d); Milk excluded because qty == 0; Rice excluded (>4d)
        assertEquals(listOf("Yogurt", "Spinach"), expiring.map { it.item.name })

        val restocks = InventoryLogic.restockSuggestions(items)
        assertEquals(2, restocks.size)
        assertTrue(restocks.any { it.name == "Milk" && it.quantity == 2.0 })
        assertTrue(restocks.any { it.name == "Spinach" && it.quantity == 1.0 })
    }

    @Test
    fun shoppingListLogic_mergesUncheckedAndLeavesCheckedUntouched() {
        val initial = listOf(
            ShoppingListItem("1", "Eggs", Category.DAIRY, 6.0, false, ShoppingSource.MANUAL, addedAt = "2026-12-20T00:00:00Z"),
            ShoppingListItem("2", "Milk", Category.DAIRY, 1.0, true, ShoppingSource.MANUAL, addedAt = "2026-12-20T00:00:00Z"),
        )

        val res1 = ShoppingListLogic.mergeIntoList(
            initial,
            ShoppingDraft("  eggs ", Category.DAIRY, 6.0, ShoppingSource.MEAL),
            genId = { "new-1" },
            nowIso = { "2026-12-20T01:00:00Z" },
        )
        assertEquals(2, res1.list.size)
        assertEquals(12.0, res1.list.first { it.id == "1" }.quantity, 0.001)

        val res2 = ShoppingListLogic.mergeIntoList(
            res1.list,
            ShoppingDraft("Milk", Category.DAIRY, 1.0, ShoppingSource.RESTOCK),
            genId = { "new-2" },
            nowIso = { "2026-12-20T01:00:00Z" },
        )
        // Checked Milk stays untouched; a new unchecked Milk row is added
        assertEquals(3, res2.list.size)
        assertTrue(res2.list.any { it.id == "new-2" && !it.checked })
    }

    @Test
    fun mealPlannerLogic_aggregatesRequirementsOnceBeforeSubtractingInventory() {
        val now = "2026-12-20T00:00:00Z"
        val omelette = MealPlannerLogic.mealCatalog.first { it.id == "meal-omelette" } // 6 eggs for 2 servings
        var plan = MealPlan("p1", "2026-12-14", emptyList(), now, now)
        plan = MealPlannerLogic.upsertPlanEntry(plan, day = 0, slot = MealSlot.BREAKFAST, meal = omelette, servings = 2, genId = { "e1" })
        plan = MealPlannerLogic.upsertPlanEntry(plan, day = 1, slot = MealSlot.BREAKFAST, meal = omelette, servings = 2, genId = { "e2" })

        val inventory = listOf(
            InventoryItem("inv-eggs", "Eggs", Category.DAIRY, 8.0, 4.0, StorageLocation.FRIDGE, true, null, now),
        )

        val reqs = MealPlannerLogic.planRequirements(plan)
        val eggReq = reqs.first { it.key == "egg" }
        assertEquals(12.0, eggReq.quantity, 0.001)
        assertEquals(2, eggReq.contributions.size)

        val drafts = MealPlannerLogic.generatePlanList(plan, inventory, emptyList())
        val eggDraft = drafts.first { it.name.equals("Eggs", ignoreCase = true) }
        // 12 needed - 8 in stock = 4 to buy
        assertEquals(4.0, eggDraft.quantity, 0.001)
    }

    @Test
    fun mealPlannerLogic_ranksCookableMealsAndFiltersVegetarian() {
        val now = Instant.parse("2026-12-20T12:00:00Z")
        val inventory = listOf(
            InventoryItem("1", "Eggs", Category.DAIRY, 6.0, 2.0, StorageLocation.FRIDGE, true, null, now.toString()),
            InventoryItem("2", "Spinach", Category.PRODUCE, 1.0, 1.0, StorageLocation.FRIDGE, true, now.plus(1, ChronoUnit.DAYS).toString(), now.toString()),
            InventoryItem("3", "Cheddar Cheese", Category.DAIRY, 1.0, 1.0, StorageLocation.FRIDGE, false, null, now.toString()),
            InventoryItem("4", "Tomatoes", Category.PRODUCE, 2.0, 1.0, StorageLocation.FRIDGE, false, null, now.toString()),
            InventoryItem("5", "Butter", Category.DAIRY, 1.0, 1.0, StorageLocation.FRIDGE, false, null, now.toString()),
        )

        val ready = MealPlannerLogic.rankCookable(
            MealPlannerLogic.mealCatalog,
            inventory,
            filter = CookableFilter.READY,
            now = now,
        )
        assertEquals(1, ready.size)
        assertEquals("Garden Omelette", ready.first().meal.name)
        assertTrue(ready.first().usesExpiring)

        val veg = MealPlannerLogic.rankCookable(
            MealPlannerLogic.mealCatalog,
            inventory,
            filter = CookableFilter.VEGETARIAN,
            now = now,
        )
        assertTrue(veg.none { it.meal.name == "Chicken Stir-Fry" })
        assertFalse(veg.isEmpty())
    }

    @Test
    fun substitutionEngine_returnsOfflineAlternatives() {
        val swaps = SubstitutionEngine.suggestionsFor("Heavy Cream")
        assertFalse(swaps.isEmpty())
        assertTrue(swaps.first().replacement.contains("Coconut", ignoreCase = true))
    }
}
