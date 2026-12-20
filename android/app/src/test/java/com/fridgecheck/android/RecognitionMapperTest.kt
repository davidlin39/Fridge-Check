package com.fridgecheck.android

import com.fridgecheck.android.data.remote.dto.BackendDetectionDto
import com.fridgecheck.android.data.remote.dto.GeneratedIngredientDto
import com.fridgecheck.android.data.remote.dto.GeneratedRecipeDto
import com.fridgecheck.android.data.remote.dto.RecipeIngredientDto
import com.fridgecheck.android.data.remote.dto.RecipeScanResponseDto
import com.fridgecheck.android.domain.logic.RecognitionMapper
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.MealSource
import com.fridgecheck.android.domain.model.StorageLocation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecognitionMapperTest {

    @Test
    fun mapsBackendCategoriesAndDedupesDetections() {
        val raw = listOf(
            BackendDetectionDto("Broccoli", "vegetables", 2.0, 0.94, "fridge", false),
            BackendDetectionDto("broccoli", "vegetables", 1.0, 0.80, "fridge", false),
            BackendDetectionDto("Salmon", "seafood", null, 0.88, "freezer", false),
            BackendDetectionDto("Jasmine Rice", "grains", 1.0, 1.5, "pantry", false),
            BackendDetectionDto("   ", "other", 1.0, 0.5, "unknown", false),
        )

        val mapped = RecognitionMapper.mapDetections(raw)
        assertEquals(3, mapped.size)

        assertEquals("Broccoli", mapped[0].name)
        assertEquals(Category.PRODUCE, mapped[0].category)
        assertEquals(StorageLocation.FRIDGE, mapped[0].location)
        assertFalse(mapped[0].requiresConfirmation)

        assertEquals("Salmon", mapped[1].name)
        assertEquals(Category.MEAT, mapped[1].category)
        assertEquals(StorageLocation.FREEZER, mapped[1].location)
        assertNull(mapped[1].quantity)
        assertTrue(mapped[1].requiresConfirmation)

        assertEquals("Jasmine Rice", mapped[2].name)
        assertEquals(Category.PANTRY, mapped[2].category)
        assertEquals(1.0, mapped[2].confidence, 0.001)
    }

    @Test
    fun mapsScannedRecipeAndTracksInferredFields() {
        val dto = RecipeScanResponseDto(
            name = "Garlic Butter Shrimp",
            nameInferred = true,
            servings = null,
            servingsInferred = true,
            ingredients = listOf(
                RecipeIngredientDto("Shrimp", 1.0, false),
                RecipeIngredientDto("Garlic", null, true),
            ),
            instructions = listOf("Saute garlic in butter.", "Cook shrimp 3 minutes."),
        )

        val scanned = RecognitionMapper.mapScannedRecipe(dto, genId = { "scan-meal-1" })
        assertEquals("Garlic Butter Shrimp", scanned.meal.name)
        assertEquals(4, scanned.meal.servings)
        assertEquals(MealSource.IMPORTED, scanned.meal.source)
        assertEquals(2, scanned.meal.ingredients.size)
        assertTrue(scanned.meal.ingredients[1].uncertain)
        assertEquals(listOf("recipe name", "servings", "some ingredient amounts"), scanned.inferredFields)
    }

    @Test
    fun mapsGeneratedRecipeDto() {
        val dto = GeneratedRecipeDto(
            name = "Lemon Herb Chicken",
            description = "Bright weeknight skillet",
            servings = 4,
            prepMinutes = 10,
            cookMinutes = 20,
            ingredients = listOf(
                GeneratedIngredientDto("Chicken Breast", 2.0, "meat", false),
                GeneratedIngredientDto("Fresh Parsley", 1.0, "vegetables", true),
            ),
            instructions = listOf("Season chicken", "Sear until golden"),
        )

        val meal = RecognitionMapper.mapGeneratedRecipe(dto, genId = { "gen-1" })
        assertEquals("Lemon Herb Chicken", meal.name)
        assertEquals(30, meal.prepMinutes + meal.cookMinutes)
        assertEquals(Category.MEAT, meal.ingredients[0].category)
        assertTrue(meal.ingredients[1].optional)
        assertEquals(MealSource.GENERATED, meal.source)
    }
}
