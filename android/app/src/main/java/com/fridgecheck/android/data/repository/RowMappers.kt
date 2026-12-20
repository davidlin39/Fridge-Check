package com.fridgecheck.android.data.repository

import com.fridgecheck.android.data.remote.dto.DietaryPrefsRowDto
import com.fridgecheck.android.data.remote.dto.InventoryRowDto
import com.fridgecheck.android.data.remote.dto.MealPlanRowDto
import com.fridgecheck.android.data.remote.dto.SavedRecipeRowDto
import com.fridgecheck.android.data.remote.dto.ScanHistoryRowDto
import com.fridgecheck.android.data.remote.dto.ShoppingListRowDto
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealSource
import com.fridgecheck.android.domain.model.ScanRecord
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StorageLocation
import java.time.Instant

object RowMappers {
    fun InventoryRowDto.toDomain(): InventoryItem = InventoryItem(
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

    fun InventoryItem.toRow(userId: String): InventoryRowDto = InventoryRowDto(
        id = id,
        userId = userId,
        name = name,
        category = category.apiValue,
        quantity = quantity,
        lowAt = lowAt,
        location = location.apiValue,
        staple = staple,
        expiresAt = expiresAt,
        addedAt = addedAt,
    )

    fun ShoppingListRowDto.toDomain(): ShoppingListItem = ShoppingListItem(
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

    fun ShoppingListItem.toRow(userId: String): ShoppingListRowDto = ShoppingListRowDto(
        id = id,
        userId = userId,
        name = name,
        category = category.apiValue,
        quantity = quantity,
        checked = checked,
        source = source.apiValue,
        reason = reason,
        contributions = contributions,
        addedAt = addedAt,
    )

    fun SavedRecipeRowDto.toDomain(): Meal = Meal(
        id = id,
        name = name,
        servings = servings.coerceAtLeast(1),
        prepMinutes = prepMinutes.coerceAtLeast(0),
        source = MealSource.SAVED,
        ingredients = ingredients,
        instructions = instructions,
    )

    fun Meal.toSavedRow(userId: String): SavedRecipeRowDto = SavedRecipeRowDto(
        id = id,
        userId = userId,
        name = name,
        servings = servings,
        prepMinutes = prepMinutes + cookMinutes,
        ingredients = ingredients,
        instructions = instructions,
    )

    fun MealPlanRowDto.toDomain(): MealPlan = MealPlan(
        id = id,
        weekStart = weekStart,
        entries = entries,
        createdAt = createdAt ?: Instant.now().toString(),
        updatedAt = updatedAt ?: Instant.now().toString(),
    )

    fun MealPlan.toRow(userId: String): MealPlanRowDto = MealPlanRowDto(
        id = id,
        userId = userId,
        weekStart = weekStart,
        entries = entries,
        createdAt = createdAt,
        updatedAt = updatedAt,
    )

    fun ScanHistoryRowDto.toDomain(): ScanRecord = ScanRecord(
        id = id,
        createdAt = createdAt,
        source = source,
        detections = detections,
    )

    fun ScanRecord.toRow(userId: String): ScanHistoryRowDto = ScanHistoryRowDto(
        id = id,
        userId = userId,
        createdAt = createdAt,
        source = source,
        detections = detections,
    )

    fun DietaryPrefsRowDto.toDomain(): DietaryPrefs = DietaryPrefs(
        tags = tags,
        maxMinutes = maxMinutes,
    )

    fun DietaryPrefs.toRow(userId: String): DietaryPrefsRowDto = DietaryPrefsRowDto(
        userId = userId,
        tags = tags,
        maxMinutes = maxMinutes,
    )
}
