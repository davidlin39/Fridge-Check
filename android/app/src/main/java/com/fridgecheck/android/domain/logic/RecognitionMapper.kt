package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.data.remote.dto.BackendDetectionDto
import com.fridgecheck.android.data.remote.dto.GeneratedRecipeDto
import com.fridgecheck.android.data.remote.dto.RecipeScanResponseDto
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealIngredient
import com.fridgecheck.android.domain.model.MealSource
import com.fridgecheck.android.domain.model.ScannedRecipe
import com.fridgecheck.android.domain.model.StorageLocation
import java.util.UUID

/**
 * Maps backend recognition vocabulary (backend/app/schemas.py) to app domain models,
 * matching mobile/src/lib/recognition-map.ts.
 */
object RecognitionMapper {
    private val backendCategoryMap = mapOf(
        "dairy" to Category.DAIRY,
        "meat" to Category.MEAT,
        "seafood" to Category.MEAT,
        "vegetables" to Category.PRODUCE,
        "fruits" to Category.PRODUCE,
        "beverages" to Category.BEVERAGES,
        "condiments" to Category.CONDIMENTS,
        "grains" to Category.PANTRY,
        "frozen_foods" to Category.FROZEN,
        "takeout" to Category.TAKEOUT,
        "leftovers" to Category.TAKEOUT,
        "other" to Category.OTHER,
    )

    private val backendLocationMap = mapOf(
        "fridge" to StorageLocation.FRIDGE,
        "freezer" to StorageLocation.FREEZER,
        "pantry" to StorageLocation.PANTRY,
    )

    fun mapCategory(raw: String?): Category =
        backendCategoryMap[raw?.lowercase()] ?: Category.OTHER

    fun mapDetection(raw: BackendDetectionDto): DetectedItem? {
        val name = raw.name?.trim().orEmpty()
        if (name.isEmpty()) return null
        return DetectedItem(
            name = name,
            category = mapCategory(raw.category),
            confidence = (raw.confidence ?: 0.5).coerceIn(0.0, 1.0),
            quantity = raw.quantity,
            location = backendLocationMap[raw.location?.lowercase()],
            requiresConfirmation = (raw.requiresConfirmation == true) || raw.quantity == null,
        )
    }

    fun mapDetections(rawList: List<BackendDetectionDto>): List<DetectedItem> {
        val seen = mutableSetOf<String>()
        val out = mutableListOf<DetectedItem>()
        for (raw in rawList) {
            val mapped = mapDetection(raw) ?: continue
            val key = mapped.name.lowercase()
            if (seen.add(key)) {
                out.add(mapped)
            }
        }
        return out
    }

    fun mapScannedRecipe(
        raw: RecipeScanResponseDto,
        genId: () -> String = { "meal-scanned-${UUID.randomUUID()}" },
    ): ScannedRecipe {
        val inferred = mutableListOf<String>()
        if (raw.nameInferred == true) inferred.add("recipe name")
        if (raw.servingsInferred == true || raw.servings == null) inferred.add("servings")
        if (raw.ingredients.orEmpty().any { it.inferred == true }) {
            inferred.add("some ingredient amounts")
        }

        val ingredients = raw.ingredients.orEmpty().mapNotNull { ing ->
            val name = ing.name?.trim().orEmpty()
            if (name.isEmpty()) return@mapNotNull null
            MealIngredient(
                name = name,
                category = Category.OTHER,
                quantity = ing.quantity ?: 1.0,
                uncertain = ing.inferred == true,
            )
        }

        val instructions = raw.instructions.orEmpty().filter { it.isNotBlank() }

        return ScannedRecipe(
            meal = Meal(
                id = genId(),
                name = raw.name?.trim().takeIf { !it.isNullOrEmpty() } ?: "Scanned Recipe",
                servings = (raw.servings?.toInt() ?: 4).coerceAtLeast(1),
                prepMinutes = 20,
                source = MealSource.IMPORTED,
                ingredients = ingredients,
                instructions = instructions,
            ),
            inferredFields = inferred,
            instructions = instructions,
        )
    }

    fun mapGeneratedRecipe(
        raw: GeneratedRecipeDto,
        genId: () -> String = { "meal-gen-${UUID.randomUUID()}" },
    ): Meal {
        val ingredients = raw.ingredients.orEmpty().mapNotNull { ing ->
            val name = ing.name?.trim().orEmpty()
            if (name.isEmpty()) return@mapNotNull null
            MealIngredient(
                name = name,
                category = mapCategory(ing.category),
                quantity = ing.quantity ?: 1.0,
                optional = ing.optional == true,
                uncertain = ing.quantity == null,
            )
        }
        return Meal(
            id = genId(),
            name = raw.name?.trim().takeIf { !it.isNullOrEmpty() } ?: "AI Recipe",
            servings = (raw.servings ?: 4).coerceAtLeast(1),
            prepMinutes = (raw.prepMinutes ?: 20).coerceAtLeast(0),
            cookMinutes = (raw.cookMinutes ?: 0).coerceAtLeast(0),
            description = raw.description?.takeIf { it.isNotBlank() },
            source = MealSource.GENERATED,
            ingredients = ingredients,
            instructions = raw.instructions.orEmpty().filter { it.isNotBlank() },
        )
    }
}
