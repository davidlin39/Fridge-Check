package com.fridgecheck.android.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.fridgecheck.android.data.local.entity.DietaryPrefsEntity
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.MealPlanEntity
import com.fridgecheck.android.data.local.entity.SavedRecipeEntity
import com.fridgecheck.android.data.local.entity.ScanRecordEntity
import com.fridgecheck.android.data.local.entity.ShoppingListEntity
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Single

@Dao
interface InventoryDao {
    @Query("SELECT * FROM inventory_items ORDER BY added_at ASC")
    fun observeAll(): Flowable<List<InventoryEntity>>

    @Query("SELECT * FROM inventory_items ORDER BY added_at ASC")
    fun getAllOnce(): Single<List<InventoryEntity>>

    @Query("SELECT * FROM inventory_items WHERE id = :id LIMIT 1")
    fun getById(id: String): Single<InventoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(item: InventoryEntity): Completable

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertAll(items: List<InventoryEntity>): Completable

    @Query("DELETE FROM inventory_items WHERE id = :id")
    fun deleteById(id: String): Completable

    @Query("DELETE FROM inventory_items")
    fun clearAll(): Completable
}

@Dao
interface ShoppingListDao {
    @Query("SELECT * FROM shopping_list_items ORDER BY checked ASC, added_at ASC")
    fun observeAll(): Flowable<List<ShoppingListEntity>>

    @Query("SELECT * FROM shopping_list_items ORDER BY added_at ASC")
    fun getAllOnce(): Single<List<ShoppingListEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(item: ShoppingListEntity): Completable

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertAll(items: List<ShoppingListEntity>): Completable

    @Query("DELETE FROM shopping_list_items WHERE id = :id")
    fun deleteById(id: String): Completable

    @Query("DELETE FROM shopping_list_items WHERE id IN (:ids)")
    fun deleteByIds(ids: List<String>): Completable

    @Query("DELETE FROM shopping_list_items")
    fun clearAll(): Completable
}

@Dao
interface SavedRecipeDao {
    @Query("SELECT * FROM saved_recipes ORDER BY name ASC")
    fun observeAll(): Flowable<List<SavedRecipeEntity>>

    @Query("SELECT * FROM saved_recipes")
    fun getAllOnce(): Single<List<SavedRecipeEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(recipe: SavedRecipeEntity): Completable

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertAll(recipes: List<SavedRecipeEntity>): Completable

    @Query("DELETE FROM saved_recipes WHERE id = :id")
    fun deleteById(id: String): Completable

    @Query("DELETE FROM saved_recipes")
    fun clearAll(): Completable
}

@Dao
interface MealPlanDao {
    @Query("SELECT * FROM meal_plans ORDER BY week_start ASC")
    fun observeAll(): Flowable<List<MealPlanEntity>>

    @Query("SELECT * FROM meal_plans WHERE week_start = :weekStart LIMIT 1")
    fun observeByWeek(weekStart: String): Flowable<List<MealPlanEntity>>

    @Query("SELECT * FROM meal_plans")
    fun getAllOnce(): Single<List<MealPlanEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(plan: MealPlanEntity): Completable

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertAll(plans: List<MealPlanEntity>): Completable

    @Query("DELETE FROM meal_plans")
    fun clearAll(): Completable
}

@Dao
interface ScanRecordDao {
    @Query("SELECT * FROM scan_history ORDER BY created_at DESC")
    fun observeAll(): Flowable<List<ScanRecordEntity>>

    @Query("SELECT * FROM scan_history ORDER BY created_at DESC")
    fun getAllOnce(): Single<List<ScanRecordEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(record: ScanRecordEntity): Completable

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertAll(records: List<ScanRecordEntity>): Completable

    @Query("DELETE FROM scan_history")
    fun clearAll(): Completable
}

@Dao
interface DietaryPrefsDao {
    @Query("SELECT * FROM dietary_preferences WHERE id = 'singleton' LIMIT 1")
    fun observe(): Flowable<List<DietaryPrefsEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(entity: DietaryPrefsEntity): Completable

    @Query("DELETE FROM dietary_preferences")
    fun clearAll(): Completable
}
