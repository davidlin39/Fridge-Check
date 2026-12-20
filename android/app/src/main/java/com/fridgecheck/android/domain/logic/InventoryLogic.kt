package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.StockStatus
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.ceil

data class ExpiringItem(
    val item: InventoryItem,
    val daysLeft: Int,
)

data class RestockSuggestion(
    val name: String,
    val category: Category,
    val quantity: Double,
    val reason: String,
)

/**
 * Pure inventory domain logic mirroring mobile/src/domain/inventory.ts.
 */
object InventoryLogic {
    private const val MILLIS_PER_DAY = 86_400_000.0

    fun stockStatus(item: InventoryItem): StockStatus = when {
        item.quantity <= 0.0 -> StockStatus.OUT
        item.quantity <= item.lowAt -> StockStatus.LOW
        else -> StockStatus.IN_STOCK
    }

    fun daysUntilExpiry(
        expiresAt: String?,
        now: Instant = Instant.now(),
    ): Int? {
        if (expiresAt.isNullOrBlank()) return null
        val targetInstant = parseIsoInstant(expiresAt) ?: return null
        val diffMs = (targetInstant.toEpochMilli() - now.toEpochMilli()).toDouble()
        return ceil(diffMs / MILLIS_PER_DAY).toInt()
    }

    fun parseIsoInstant(raw: String): Instant? =
        runCatching { Instant.parse(raw) }.getOrElse {
            runCatching {
                LocalDate.parse(raw.take(10))
                    .atStartOfDay(ZoneOffset.UTC)
                    .toInstant()
            }.getOrNull()
        }

    fun expiringSoon(
        items: List<InventoryItem>,
        withinDays: Int = 4,
        now: Instant = Instant.now(),
    ): List<ExpiringItem> = items
        .mapNotNull { item ->
            if (item.quantity <= 0.0) return@mapNotNull null
            val days = daysUntilExpiry(item.expiresAt, now) ?: return@mapNotNull null
            if (days <= withinDays) ExpiringItem(item, days) else null
        }
        .sortedBy { it.daysLeft }

    fun restockSuggestions(items: List<InventoryItem>): List<RestockSuggestion> {
        val out = mutableListOf<RestockSuggestion>()
        for (item in items) {
            if (!item.staple) continue
            when (stockStatus(item)) {
                StockStatus.OUT -> out.add(
                    RestockSuggestion(
                        name = item.name,
                        category = item.category,
                        quantity = maxOf(1.0, item.lowAt + 1.0),
                        reason = "Out of stock — you usually keep this",
                    ),
                )
                StockStatus.LOW -> out.add(
                    RestockSuggestion(
                        name = item.name,
                        category = item.category,
                        quantity = maxOf(1.0, item.lowAt + 1.0 - item.quantity),
                        reason = "Running low",
                    ),
                )
                StockStatus.IN_STOCK -> Unit
            }
        }
        return out
    }

    fun matchInventory(
        inventory: List<InventoryItem>,
        ingredientName: String,
    ): List<InventoryItem> {
        val key = IngredientNormalizer.normalizeIngredient(ingredientName)
        return inventory.filter { IngredientNormalizer.normalizeIngredient(it.name) == key }
    }
}
