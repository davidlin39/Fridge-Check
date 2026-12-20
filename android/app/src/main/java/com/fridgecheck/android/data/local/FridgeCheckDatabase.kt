package com.fridgecheck.android.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import androidx.room.TypeConverter
import androidx.room.TypeConverters
import com.fridgecheck.android.data.local.dao.DietaryPrefsDao
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.dao.MealPlanDao
import com.fridgecheck.android.data.local.dao.SavedRecipeDao
import com.fridgecheck.android.data.local.dao.ScanRecordDao
import com.fridgecheck.android.data.local.dao.ShoppingListDao
import com.fridgecheck.android.data.local.entity.DietaryPrefsEntity
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.MealPlanEntity
import com.fridgecheck.android.data.local.entity.SavedRecipeEntity
import com.fridgecheck.android.data.local.entity.ScanRecordEntity
import com.fridgecheck.android.data.local.entity.ShoppingListEntity
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.MealIngredient
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken

class FridgeCheckTypeConverters {
    private val gson = Gson()

    @TypeConverter
    fun fromStringList(value: List<String>?): String? =
        value?.let { gson.toJson(it) }

    @TypeConverter
    fun toStringList(raw: String?): List<String>? =
        raw?.let { gson.fromJson(it, object : TypeToken<List<String>>() {}.type) }

    @TypeConverter
    fun fromMealIngredients(value: List<MealIngredient>): String = gson.toJson(value)

    @TypeConverter
    fun toMealIngredients(raw: String): List<MealIngredient> =
        gson.fromJson(raw, object : TypeToken<List<MealIngredient>>() {}.type) ?: emptyList()

    @TypeConverter
    fun fromMealPlanEntries(value: List<MealPlanEntry>): String = gson.toJson(value)

    @TypeConverter
    fun toMealPlanEntries(raw: String): List<MealPlanEntry> =
        gson.fromJson(raw, object : TypeToken<List<MealPlanEntry>>() {}.type) ?: emptyList()

    @TypeConverter
    fun fromDetections(value: List<DetectedItem>): String = gson.toJson(value)

    @TypeConverter
    fun toDetections(raw: String): List<DetectedItem> =
        gson.fromJson(raw, object : TypeToken<List<DetectedItem>>() {}.type) ?: emptyList()
}

@Database(
    entities = [
        InventoryEntity::class,
        ShoppingListEntity::class,
        SavedRecipeEntity::class,
        MealPlanEntity::class,
        ScanRecordEntity::class,
        DietaryPrefsEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
@TypeConverters(FridgeCheckTypeConverters::class)
abstract class FridgeCheckDatabase : RoomDatabase() {
    abstract fun inventoryDao(): InventoryDao
    abstract fun shoppingListDao(): ShoppingListDao
    abstract fun savedRecipeDao(): SavedRecipeDao
    abstract fun mealPlanDao(): MealPlanDao
    abstract fun scanRecordDao(): ScanRecordDao
    abstract fun dietaryPrefsDao(): DietaryPrefsDao
}
