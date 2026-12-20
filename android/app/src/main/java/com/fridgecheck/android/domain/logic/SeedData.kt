package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.ScanRecord
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StorageLocation
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * Interactive Demo Mode seed data mirroring mobile/src/data/mock.ts.
 */
object SeedData {
    private fun daysAgo(days: Long): String =
        Instant.now().minus(days, ChronoUnit.DAYS).toString()

    private fun daysFromNow(days: Long): String =
        Instant.now().plus(days, ChronoUnit.DAYS).toString()

    fun demoInventory(): List<InventoryItem> = listOf(
        InventoryItem("inv-1", "Whole Milk", Category.DAIRY, 1.0, 1.0, StorageLocation.FRIDGE, true, daysFromNow(2), daysAgo(2)),
        InventoryItem("inv-2", "Eggs", Category.DAIRY, 6.0, 4.0, StorageLocation.FRIDGE, true, daysFromNow(9), daysAgo(3)),
        InventoryItem("inv-3", "Greek Yogurt", Category.DAIRY, 2.0, 2.0, StorageLocation.FRIDGE, true, daysFromNow(3), daysAgo(4)),
        InventoryItem("inv-4", "Butter", Category.DAIRY, 1.0, 1.0, StorageLocation.FRIDGE, false, daysFromNow(24), daysAgo(9)),
        InventoryItem("inv-5", "Spinach", Category.PRODUCE, 1.0, 1.0, StorageLocation.FRIDGE, true, daysFromNow(1), daysAgo(1)),
        InventoryItem("inv-6", "Tomatoes", Category.PRODUCE, 3.0, 2.0, StorageLocation.FRIDGE, false, daysFromNow(4), daysAgo(2)),
        InventoryItem("inv-7", "Avocados", Category.PRODUCE, 0.0, 2.0, StorageLocation.FRIDGE, true, null, daysAgo(6)),
        InventoryItem("inv-8", "Bell Peppers", Category.PRODUCE, 2.0, 1.0, StorageLocation.FRIDGE, false, daysFromNow(6), daysAgo(3)),
        InventoryItem("inv-9", "Chicken Breast", Category.MEAT, 1.0, 1.0, StorageLocation.FRIDGE, true, daysFromNow(2), daysAgo(1)),
        InventoryItem("inv-10", "Salmon Fillet", Category.MEAT, 0.0, 1.0, StorageLocation.FREEZER, false, null, daysAgo(12)),
        InventoryItem("inv-11", "Frozen Peas", Category.FROZEN, 2.0, 1.0, StorageLocation.FREEZER, false, null, daysAgo(15)),
        InventoryItem("inv-12", "Sourdough Bread", Category.BAKERY, 1.0, 1.0, StorageLocation.PANTRY, true, daysFromNow(3), daysAgo(2)),
        InventoryItem("inv-13", "Jasmine Rice", Category.PANTRY, 1.0, 1.0, StorageLocation.PANTRY, true, null, daysAgo(20)),
        InventoryItem("inv-14", "Penne Pasta", Category.PANTRY, 3.0, 1.0, StorageLocation.PANTRY, false, null, daysAgo(14)),
        InventoryItem("inv-15", "Orange Juice", Category.BEVERAGES, 1.0, 1.0, StorageLocation.FRIDGE, true, daysFromNow(7), daysAgo(2)),
        InventoryItem("inv-16", "Soy Sauce", Category.CONDIMENTS, 1.0, 1.0, StorageLocation.PANTRY, false, null, daysAgo(30)),
    )

    fun demoShoppingList(): List<ShoppingListItem> = listOf(
        ShoppingListItem("list-1", "Avocados", Category.PRODUCE, 3.0, false, ShoppingSource.RESTOCK, "Out of stock — you usually keep these", null, daysAgo(1)),
        ShoppingListItem("list-2", "Cheddar Cheese", Category.DAIRY, 1.0, false, ShoppingSource.MEAL, "For Garden Omelette", listOf("Garden Omelette"), daysAgo(1)),
        ShoppingListItem("list-3", "Tortillas", Category.BAKERY, 1.0, false, ShoppingSource.MEAL, "For Salmon Tacos", listOf("Salmon Tacos"), daysAgo(1)),
        ShoppingListItem("list-4", "Paper Towels", Category.OTHER, 1.0, true, ShoppingSource.MANUAL, "Added manually", null, daysAgo(2)),
        ShoppingListItem("list-5", "Olive Oil", Category.CONDIMENTS, 1.0, false, ShoppingSource.MANUAL, "Added manually", null, daysAgo(3)),
    )

    fun demoScans(): List<ScanRecord> = listOf(
        ScanRecord(
            id = "scan-1",
            createdAt = daysAgo(2),
            source = "camera",
            detections = listOf(
                DetectedItem("Whole Milk", Category.DAIRY, 0.96, 1.0, StorageLocation.FRIDGE),
                DetectedItem("Eggs", Category.DAIRY, 0.90, 6.0, StorageLocation.FRIDGE),
                DetectedItem("Spinach", Category.PRODUCE, 0.88, 1.0, StorageLocation.FRIDGE),
            ),
        ),
    )
}
