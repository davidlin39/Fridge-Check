package com.fridgecheck.android.data.remote.dto

import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.MealIngredient
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.google.gson.annotations.SerializedName

// ── FastAPI Backend DTOs ────────────────────────────────────────────────

data class HealthResponseDto(
    val status: String? = null,
    @SerializedName("ai_enabled") val aiEnabled: Boolean = true,
)

data class BackendDetectionDto(
    val name: String? = null,
    val category: String? = null,
    val quantity: Double? = null,
    val confidence: Double? = null,
    val location: String? = null,
    @SerializedName("requires_confirmation") val requiresConfirmation: Boolean? = null,
)

data class FridgeScanResponseDto(
    val detections: List<BackendDetectionDto>? = null,
)

data class RecipeIngredientDto(
    val name: String? = null,
    val quantity: Double? = null,
    val inferred: Boolean? = null,
)

data class RecipeScanResponseDto(
    val name: String? = null,
    @SerializedName("name_inferred") val nameInferred: Boolean? = null,
    val servings: Double? = null,
    @SerializedName("servings_inferred") val servingsInferred: Boolean? = null,
    val ingredients: List<RecipeIngredientDto>? = null,
    val instructions: List<String>? = null,
)

data class MealGenerateRequestDto(
    val request: String,
    val servings: Int = 4,
    val dietary: List<String> = emptyList(),
    val exclude: List<String> = emptyList(),
    @SerializedName("max_minutes") val maxMinutes: Int? = null,
)

data class GeneratedIngredientDto(
    val name: String? = null,
    val quantity: Double? = null,
    val category: String? = null,
    val optional: Boolean? = null,
)

data class GeneratedRecipeDto(
    val name: String? = null,
    val description: String? = null,
    val servings: Int? = null,
    @SerializedName("prep_minutes") val prepMinutes: Int? = null,
    @SerializedName("cook_minutes") val cookMinutes: Int? = null,
    val ingredients: List<GeneratedIngredientDto>? = null,
    val instructions: List<String>? = null,
)

data class ErrorDetailDto(
    val detail: String? = null,
    val msg: String? = null,
    @SerializedName("error_description") val errorDescription: String? = null,
    val message: String? = null,
)

// ── Supabase Auth (GoTrue) DTOs ─────────────────────────────────────────

data class SupabaseAuthRequestDto(
    val email: String,
    val password: String,
)

data class SupabaseRefreshRequestDto(
    @SerializedName("refresh_token") val refreshToken: String,
)

data class SupabaseRecoverRequestDto(
    val email: String,
)

data class SupabaseUserDto(
    val id: String? = null,
    val email: String? = null,
)

data class SupabaseAuthResponseDto(
    @SerializedName("access_token") val accessToken: String? = null,
    @SerializedName("refresh_token") val refreshToken: String? = null,
    @SerializedName("expires_in") val expiresIn: Long? = null,
    @SerializedName("expires_at") val expiresAt: Long? = null,
    val user: SupabaseUserDto? = null,
)

// ── Supabase PostgREST Row DTOs ─────────────────────────────────────────

data class InventoryRowDto(
    val id: String,
    @SerializedName("user_id") val userId: String? = null,
    val name: String,
    val category: String = "other",
    val quantity: Double = 1.0,
    @SerializedName("low_at") val lowAt: Double = 1.0,
    val location: String = "fridge",
    val staple: Boolean = false,
    @SerializedName("expires_at") val expiresAt: String? = null,
    @SerializedName("added_at") val addedAt: String,
)

data class ShoppingListRowDto(
    val id: String,
    @SerializedName("user_id") val userId: String? = null,
    val name: String,
    val category: String = "other",
    val quantity: Double = 1.0,
    val checked: Boolean = false,
    val source: String = "manual",
    val reason: String? = null,
    val contributions: List<String>? = null,
    @SerializedName("added_at") val addedAt: String,
)

data class SavedRecipeRowDto(
    val id: String,
    @SerializedName("user_id") val userId: String? = null,
    val name: String,
    val servings: Int = 4,
    @SerializedName("prep_minutes") val prepMinutes: Int = 0,
    val ingredients: List<MealIngredient> = emptyList(),
    val instructions: List<String> = emptyList(),
)

data class MealPlanRowDto(
    val id: String,
    @SerializedName("user_id") val userId: String? = null,
    @SerializedName("week_start") val weekStart: String,
    val entries: List<MealPlanEntry> = emptyList(),
    @SerializedName("created_at") val createdAt: String? = null,
    @SerializedName("updated_at") val updatedAt: String? = null,
)

data class ScanHistoryRowDto(
    val id: String,
    @SerializedName("user_id") val userId: String? = null,
    @SerializedName("created_at") val createdAt: String,
    val source: String = "camera",
    val detections: List<DetectedItem> = emptyList(),
)

data class DietaryPrefsRowDto(
    @SerializedName("user_id") val userId: String? = null,
    val tags: List<String> = emptyList(),
    @SerializedName("max_minutes") val maxMinutes: Int? = null,
)

// ── Supabase RPC Payloads ───────────────────────────────────────────────

data class PurchaseItemRpcDto(
    val id: String,
    val name: String,
    val category: String,
    val quantity: Double,
    val location: String,
)

data class RecordPurchasesRpcDto(
    @SerializedName("p_batch_id") val batchId: String,
    @SerializedName("p_items") val items: List<PurchaseItemRpcDto>,
    @SerializedName("p_list_item_ids") val listItemIds: List<String>,
)

data class CookDeductionRpcDto(
    val itemId: String,
    val amount: Double,
)

data class CookMealRpcDto(
    @SerializedName("p_batch_id") val batchId: String,
    @SerializedName("p_entry_id") val entryId: String?,
    @SerializedName("p_meal_name") val mealName: String,
    @SerializedName("p_servings") val servings: Int,
    @SerializedName("p_ingredients") val ingredients: List<MealIngredient>,
    @SerializedName("p_deductions") val deductions: List<CookDeductionRpcDto>,
)
