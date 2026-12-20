package com.fridgecheck.android.data.remote

import com.fridgecheck.android.data.remote.dto.CookMealRpcDto
import com.fridgecheck.android.data.remote.dto.DietaryPrefsRowDto
import com.fridgecheck.android.data.remote.dto.InventoryRowDto
import com.fridgecheck.android.data.remote.dto.MealPlanRowDto
import com.fridgecheck.android.data.remote.dto.RecordPurchasesRpcDto
import com.fridgecheck.android.data.remote.dto.SavedRecipeRowDto
import com.fridgecheck.android.data.remote.dto.ScanHistoryRowDto
import com.fridgecheck.android.data.remote.dto.ShoppingListRowDto
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Single
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Query

/**
 * Retrofit contract for Supabase PostgREST tables & RPC functions (matching mobile/src/lib/sync.ts).
 */
interface SupabaseRestService {
    @GET("rest/v1/inventory_items")
    fun fetchInventory(
        @Query("select") select: String = "*",
        @Query("order") order: String = "added_at.asc",
    ): Single<List<InventoryRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/inventory_items")
    fun upsertInventory(
        @Query("on_conflict") onConflict: String = "id",
        @Body rows: List<InventoryRowDto>,
    ): Completable

    @DELETE("rest/v1/inventory_items")
    fun deleteInventoryById(
        @Query("id") idFilter: String,
    ): Completable

    @GET("rest/v1/shopping_list_items")
    fun fetchShoppingList(
        @Query("select") select: String = "*",
        @Query("order") order: String = "added_at.asc",
    ): Single<List<ShoppingListRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/shopping_list_items")
    fun upsertShoppingList(
        @Query("on_conflict") onConflict: String = "id",
        @Body rows: List<ShoppingListRowDto>,
    ): Completable

    @DELETE("rest/v1/shopping_list_items")
    fun deleteShoppingListById(
        @Query("id") idFilter: String,
    ): Completable

    @GET("rest/v1/saved_recipes")
    fun fetchSavedRecipes(
        @Query("select") select: String = "*",
        @Query("order") order: String = "created_at.asc",
    ): Single<List<SavedRecipeRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/saved_recipes")
    fun upsertSavedRecipes(
        @Query("on_conflict") onConflict: String = "id",
        @Body rows: List<SavedRecipeRowDto>,
    ): Completable

    @DELETE("rest/v1/saved_recipes")
    fun deleteSavedRecipeById(
        @Query("id") idFilter: String,
    ): Completable

    @GET("rest/v1/meal_plans")
    fun fetchMealPlans(
        @Query("select") select: String = "*",
        @Query("order") order: String = "week_start.asc",
    ): Single<List<MealPlanRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/meal_plans")
    fun upsertMealPlans(
        @Query("on_conflict") onConflict: String = "id",
        @Body rows: List<MealPlanRowDto>,
    ): Completable

    @GET("rest/v1/scan_history")
    fun fetchScanHistory(
        @Query("select") select: String = "*",
        @Query("order") order: String = "created_at.desc",
    ): Single<List<ScanHistoryRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/scan_history")
    fun upsertScanHistory(
        @Query("on_conflict") onConflict: String = "id",
        @Body rows: List<ScanHistoryRowDto>,
    ): Completable

    @GET("rest/v1/dietary_preferences")
    fun fetchDietaryPreferences(
        @Query("select") select: String = "*",
    ): Single<List<DietaryPrefsRowDto>>

    @Headers("Prefer: resolution=merge-duplicates,return=minimal")
    @POST("rest/v1/dietary_preferences")
    fun upsertDietaryPreferences(
        @Query("on_conflict") onConflict: String = "user_id",
        @Body row: DietaryPrefsRowDto,
    ): Completable

    @POST("rest/v1/rpc/record_purchases")
    fun recordPurchases(
        @Body payload: RecordPurchasesRpcDto,
    ): Completable

    @POST("rest/v1/rpc/cook_meal")
    fun cookMeal(
        @Body payload: CookMealRpcDto,
    ): Completable
}
