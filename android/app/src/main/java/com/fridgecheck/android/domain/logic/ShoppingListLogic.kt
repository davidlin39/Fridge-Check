package com.fridgecheck.android.domain.logic

import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import java.time.Instant
import java.util.UUID

data class ShoppingDraft(
    val name: String,
    val category: Category,
    val quantity: Double,
    val source: ShoppingSource,
    val reason: String? = null,
    val contributions: List<String>? = null,
)

data class ShoppingSection(
    val category: Category,
    val label: String,
    val items: List<ShoppingListItem>,
)

data class MergeListResult(
    val list: List<ShoppingListItem>,
    val added: List<ShoppingListItem>,
    val merged: List<ShoppingListItem>,
)

/**
 * Pure shopping list logic matching mobile/src/domain/shoppingList.ts.
 */
object ShoppingListLogic {

    fun mergeIntoList(
        list: List<ShoppingListItem>,
        draft: ShoppingDraft,
        genId: () -> String = { UUID.randomUUID().toString() },
        nowIso: () -> String = { Instant.now().toString() },
    ): MergeListResult {
        val key = IngredientNormalizer.normalizeName(draft.name)
        val existing = list.firstOrNull {
            IngredientNormalizer.normalizeName(it.name) == key && !it.checked
        }
        return if (existing != null) {
            val updated = existing.copy(
                quantity = existing.quantity + draft.quantity,
                reason = draft.reason ?: existing.reason,
                contributions = mergeContributions(existing.contributions, draft.contributions),
            )
            MergeListResult(
                list = list.map { if (it.id == existing.id) updated else it },
                added = emptyList(),
                merged = listOf(updated),
            )
        } else {
            val created = ShoppingListItem(
                id = genId(),
                name = draft.name.trim(),
                category = draft.category,
                quantity = maxOf(0.5, draft.quantity),
                checked = false,
                source = draft.source,
                reason = draft.reason,
                contributions = draft.contributions,
                addedAt = nowIso(),
            )
            MergeListResult(
                list = list + created,
                added = listOf(created),
                merged = emptyList(),
            )
        }
    }

    fun mergeAllIntoList(
        list: List<ShoppingListItem>,
        drafts: List<ShoppingDraft>,
        genId: () -> String = { UUID.randomUUID().toString() },
        nowIso: () -> String = { Instant.now().toString() },
    ): MergeListResult {
        var current = list
        val added = mutableListOf<ShoppingListItem>()
        val merged = mutableListOf<ShoppingListItem>()
        for (draft in drafts) {
            val res = mergeIntoList(current, draft, genId, nowIso)
            current = res.list
            added.addAll(res.added)
            merged.addAll(res.merged)
        }
        return MergeListResult(current, added, merged)
    }

    fun groupByCategory(list: List<ShoppingListItem>): List<ShoppingSection> {
        val sorted = list.sortedWith(compareBy<ShoppingListItem> { it.checked }.thenBy { it.name.lowercase() })
        return Category.entries.mapNotNull { category ->
            val items = sorted.filter { it.category == category }
            if (items.isNotEmpty()) {
                ShoppingSection(category = category, label = category.label, items = items)
            } else {
                null
            }
        }
    }

    fun uncheckedNormalizedKeys(list: List<ShoppingListItem>): Set<String> =
        list.filter { !it.checked }
            .map { IngredientNormalizer.normalizeIngredient(it.name) }
            .toSet()

    private fun mergeContributions(a: List<String>?, b: List<String>?): List<String>? {
        val combined = (a.orEmpty() + b.orEmpty()).distinct()
        return combined.ifEmpty { null }
    }
}
