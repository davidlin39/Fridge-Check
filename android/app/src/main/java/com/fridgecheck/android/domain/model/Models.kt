package com.fridgecheck.android.domain.model

import androidx.compose.ui.graphics.Color
import com.google.gson.annotations.SerializedName

enum class Category(
    val apiValue: String,
    val label: String,
    val defaultLocation: StorageLocation,
    val badgeBgHex: Long,
    val badgeIconHex: Long,
) {
    @SerializedName("produce") PRODUCE("produce", "Produce", StorageLocation.FRIDGE, 0xFFE4F2E4, 0xFF2D6A4F),
    @SerializedName("dairy") DAIRY("dairy", "Dairy & Eggs", StorageLocation.FRIDGE, 0xFFFFF3D6, 0xFF92680F),
    @SerializedName("meat") MEAT("meat", "Meat & Fish", StorageLocation.FRIDGE, 0xFFFBE7E0, 0xFFB3402F),
    @SerializedName("bakery") BAKERY("bakery", "Bakery", StorageLocation.PANTRY, 0xFFF4E8D8, 0xFF8A5A2B),
    @SerializedName("pantry") PANTRY("pantry", "Pantry", StorageLocation.PANTRY, 0xFFEDE9DF, 0xFF6B5E3F),
    @SerializedName("frozen") FROZEN("frozen", "Frozen", StorageLocation.FREEZER, 0xFFDFF0F5, 0xFF2E6E8E),
    @SerializedName("beverages") BEVERAGES("beverages", "Beverages", StorageLocation.FRIDGE, 0xFFE7E3F4, 0xFF5B4B9E),
    @SerializedName("condiments") CONDIMENTS("condiments", "Condiments", StorageLocation.FRIDGE, 0xFFF0EBDA, 0xFF8C7A1F),
    @SerializedName("snacks") SNACKS("snacks", "Snacks", StorageLocation.PANTRY, 0xFFFBE9F0, 0xFFA2386B),
    @SerializedName("takeout") TAKEOUT("takeout", "Takeout", StorageLocation.FRIDGE, 0xFFFCEBD8, 0xFFB85319),
    @SerializedName("other") OTHER("other", "Other", StorageLocation.FRIDGE, 0xFFE8E8E4, 0xFF5C6660);

    val badgeColor: Color get() = Color(badgeBgHex)
    val iconColor: Color get() = Color(badgeIconHex)

    companion object {
        fun fromApi(raw: String?): Category =
            entries.firstOrNull { it.apiValue.equals(raw, ignoreCase = true) } ?: OTHER
    }
}

enum class StockStatus {
    IN_STOCK,
    LOW,
    OUT,
}

enum class StorageLocation(val apiValue: String, val label: String) {
    @SerializedName("fridge") FRIDGE("fridge", "Fridge"),
    @SerializedName("freezer") FREEZER("freezer", "Freezer"),
    @SerializedName("pantry") PANTRY("pantry", "Pantry");

    companion object {
        fun fromApi(raw: String?): StorageLocation =
            entries.firstOrNull { it.apiValue.equals(raw, ignoreCase = true) } ?: FRIDGE
    }
}

data class InventoryItem(
    val id: String,
    val name: String,
    val category: Category,
    val quantity: Double,
    val lowAt: Double = 1.0,
    val location: StorageLocation = category.defaultLocation,
    val staple: Boolean = false,
    val expiresAt: String? = null,
    val addedAt: String,
)

enum class ShoppingSource(val apiValue: String) {
    @SerializedName("restock") RESTOCK("restock"),
    @SerializedName("meal") MEAL("meal"),
    @SerializedName("manual") MANUAL("manual");

    companion object {
        fun fromApi(raw: String?): ShoppingSource =
            entries.firstOrNull { it.apiValue.equals(raw, ignoreCase = true) } ?: MANUAL
    }
}

data class ShoppingListItem(
    val id: String,
    val name: String,
    val category: Category,
    val quantity: Double,
    val checked: Boolean = false,
    val source: ShoppingSource = ShoppingSource.MANUAL,
    val reason: String? = null,
    val contributions: List<String>? = null,
    val addedAt: String,
)

data class DetectedItem(
    val name: String,
    val category: Category,
    val confidence: Double,
    val quantity: Double?,
    val location: StorageLocation? = null,
    val requiresConfirmation: Boolean = false,
)

data class ScanRecord(
    val id: String,
    val createdAt: String,
    val source: String, // "camera" | "library"
    val detections: List<DetectedItem>,
)

data class MealIngredient(
    val name: String,
    val category: Category = Category.OTHER,
    val quantity: Double = 1.0,
    val optional: Boolean = false,
    val uncertain: Boolean = false,
)

enum class MealSource(val apiValue: String) {
    @SerializedName("catalog") CATALOG("catalog"),
    @SerializedName("generated") GENERATED("generated"),
    @SerializedName("imported") IMPORTED("imported"),
    @SerializedName("saved") SAVED("saved"),
}

data class Meal(
    val id: String,
    val name: String,
    val servings: Int = 4,
    val prepMinutes: Int = 20,
    val cookMinutes: Int = 0,
    val description: String? = null,
    val source: MealSource = MealSource.CATALOG,
    val ingredients: List<MealIngredient>,
    val instructions: List<String> = emptyList(),
)

enum class MealSlot(val apiValue: String, val label: String, val defaultTime: String) {
    @SerializedName("breakfast") BREAKFAST("breakfast", "Breakfast", "08:00"),
    @SerializedName("lunch") LUNCH("lunch", "Lunch", "12:30"),
    @SerializedName("dinner") DINNER("dinner", "Dinner", "19:00"),
    @SerializedName("snack") SNACK("snack", "Snack", "15:30");

    companion object {
        fun fromApi(raw: String?): MealSlot =
            entries.firstOrNull { it.apiValue.equals(raw, ignoreCase = true) } ?: DINNER
    }
}

data class MealPlanEntry(
    val id: String,
    val day: Int, // 0 = Mon .. 6 = Sun
    val slot: MealSlot,
    val time: String? = null,
    val meal: Meal,
    val servings: Int = meal.servings,
    val cookedAt: String? = null,
)

data class MealPlan(
    val id: String,
    val weekStart: String, // ISO YYYY-MM-DD (Monday)
    val entries: List<MealPlanEntry>,
    val createdAt: String,
    val updatedAt: String,
)

data class DietaryPrefs(
    val tags: List<String> = emptyList(),
    val maxMinutes: Int? = null,
)

data class UserSession(
    val userId: String,
    val email: String,
    val accessToken: String,
    val refreshToken: String,
    val expiresAtEpochSeconds: Long,
    val isDemoMode: Boolean = false,
)

data class ScannedRecipe(
    val meal: Meal,
    val inferredFields: List<String>,
    val instructions: List<String>,
)
