package com.fridgecheck.android.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealIngredient
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.fridgecheck.android.domain.model.MealSource
import com.fridgecheck.android.domain.model.ScanRecord
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StorageLocation

@Entity(tableName = "inventory_items")
data class InventoryEntity(
    @PrimaryKey val id: String,
    val name: String,
    val category: String,
    val quantity: Double,
    @ColumnInfo(name = "low_at") val lowAt: Double,
    val location: String,
    val staple: Boolean,
    @ColumnInfo(name = "expires_at") val expiresAt: String?,
    @ColumnInfo(name = "added_at") val addedAt: String,
    @ColumnInfo(name = "pending_sync") val pendingSync: Boolean = false,
) {
    fun toDomain(): InventoryItem = InventoryItem(
        id = id,
        name = name,
        category = Category.fromApi(category),
        quantity = quantity,
        lowAt = lowAt,
        location = StorageLocation.fromApi(location),
        staple = staple,
        expiresAt = expiresAt,
        addedAt = addedAt,
    )

    companion object {
        fun fromDomain(item: InventoryItem, pendingSync: Boolean = false): InventoryEntity =
            InventoryEntity(
                id = item.id,
                name = item.name,
                category = item.category.apiValue,
                quantity = item.quantity,
                lowAt = item.lowAt,
                location = item.location.apiValue,
                staple = item.staple,
                expiresAt = item.expiresAt,
                addedAt = item.addedAt,
                pendingSync = pendingSync,
            )
    }
}

@Entity(tableName = "shopping_list_items")
data class ShoppingListEntity(
    @PrimaryKey val id: String,
    val name: String,
    val category: String,
    val quantity: Double,
    val checked: Boolean,
    val source: String,
    val reason: String?,
    val contributions: List<String>?,
    @ColumnInfo(name = "added_at") val addedAt: String,
    @ColumnInfo(name = "pending_sync") val pendingSync: Boolean = false,
) {
    fun toDomain(): ShoppingListItem = ShoppingListItem(
        id = id,
        name = name,
        category = Category.fromApi(category),
        quantity = quantity,
        checked = checked,
        source = ShoppingSource.fromApi(source),
        reason = reason,
        contributions = contributions,
        addedAt = addedAt,
    )

    companion object {
        fun fromDomain(item: ShoppingListItem, pendingSync: Boolean = false): ShoppingListEntity =
            ShoppingListEntity(
                id = item.id,
                name = item.name,
                category = item.category.apiValue,
                quantity = item.quantity,
                checked = item.checked,
                source = item.source.apiValue,
                reason = item.reason,
                contributions = item.contributions,
                addedAt = item.addedAt,
                pendingSync = pendingSync,
            )
    }
}

@Entity(tableName = "saved_recipes")
data class SavedRecipeEntity(
    @PrimaryKey val id: String,
    val name: String,
    val servings: Int,
    @ColumnInfo(name = "prep_minutes") val prepMinutes: Int,
    @ColumnInfo(name = "cook_minutes") val cookMinutes: Int,
    val description: String?,
    val source: String,
    val ingredients: List<MealIngredient>,
    val instructions: List<String>,
) {
    fun toDomain(): Meal = Meal(
        id = id,
        name = name,
        servings = servings,
        prepMinutes = prepMinutes,
        cookMinutes = cookMinutes,
        description = description,
        source = MealSource.entries.firstOrNull { it.apiValue == source } ?: MealSource.SAVED,
        ingredients = ingredients,
        instructions = instructions,
    )

    companion object {
        fun fromDomain(meal: Meal): SavedRecipeEntity = SavedRecipeEntity(
            id = meal.id,
            name = meal.name,
            servings = meal.servings,
            prepMinutes = meal.prepMinutes,
            cookMinutes = meal.cookMinutes,
            description = meal.description,
            source = meal.source.apiValue,
            ingredients = meal.ingredients,
            instructions = meal.instructions,
        )
    }
}

@Entity(tableName = "meal_plans")
data class MealPlanEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "week_start") val weekStart: String,
    val entries: List<MealPlanEntry>,
    @ColumnInfo(name = "created_at") val createdAt: String,
    @ColumnInfo(name = "updated_at") val updatedAt: String,
) {
    fun toDomain(): MealPlan = MealPlan(
        id = id,
        weekStart = weekStart,
        entries = entries,
        createdAt = createdAt,
        updatedAt = updatedAt,
    )

    companion object {
        fun fromDomain(plan: MealPlan): MealPlanEntity = MealPlanEntity(
            id = plan.id,
            weekStart = plan.weekStart,
            entries = plan.entries,
            createdAt = plan.createdAt,
            updatedAt = plan.updatedAt,
        )
    }
}

@Entity(tableName = "scan_history")
data class ScanRecordEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "created_at") val createdAt: String,
    val source: String,
    val detections: List<DetectedItem>,
) {
    fun toDomain(): ScanRecord = ScanRecord(
        id = id,
        createdAt = createdAt,
        source = source,
        detections = detections,
    )

    companion object {
        fun fromDomain(record: ScanRecord): ScanRecordEntity = ScanRecordEntity(
            id = record.id,
            createdAt = record.createdAt,
            source = record.source,
            detections = record.detections,
        )
    }
}

@Entity(tableName = "dietary_preferences")
data class DietaryPrefsEntity(
    @PrimaryKey val id: String = "singleton",
    val tags: List<String>,
    @ColumnInfo(name = "max_minutes") val maxMinutes: Int?,
) {
    fun toDomain(): DietaryPrefs = DietaryPrefs(tags = tags, maxMinutes = maxMinutes)

    companion object {
        fun fromDomain(prefs: DietaryPrefs): DietaryPrefsEntity =
            DietaryPrefsEntity(id = "singleton", tags = prefs.tags, maxMinutes = prefs.maxMinutes)
    }
}
