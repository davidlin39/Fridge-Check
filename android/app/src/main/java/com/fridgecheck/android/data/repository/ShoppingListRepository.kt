package com.fridgecheck.android.data.repository

import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.dao.ShoppingListDao
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.ShoppingListEntity
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.remote.dto.PurchaseItemRpcDto
import com.fridgecheck.android.data.remote.dto.RecordPurchasesRpcDto
import com.fridgecheck.android.data.repository.RowMappers.toDomain
import com.fridgecheck.android.data.repository.RowMappers.toRow
import com.fridgecheck.android.domain.logic.IngredientNormalizer
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.logic.ShoppingListLogic
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Single
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.max

@Singleton
class ShoppingListRepository @Inject constructor(
    private val shoppingListDao: ShoppingListDao,
    private val inventoryDao: InventoryDao,
    private val restService: SupabaseRestService,
    private val tokenStore: TokenStore,
) {
    fun observeShoppingList(): Flowable<List<ShoppingListItem>> =
        shoppingListDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    fun addOrMerge(draft: ShoppingDraft): Completable =
        shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val current = entities.map { it.toDomain() }
            val result = ShoppingListLogic.mergeIntoList(current, draft)
            val changed = result.added + result.merged
            saveAndSyncItems(changed)
        }

    fun addAllDrafts(drafts: List<ShoppingDraft>): Completable {
        if (drafts.isEmpty()) return Completable.complete()
        return shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val current = entities.map { it.toDomain() }
            val result = ShoppingListLogic.mergeAllIntoList(current, drafts)
            val changed = result.added + result.merged
            saveAndSyncItems(changed)
        }
    }

    /**
     * Replaces auto-generated (meal/restock) unchecked items while preserving manual and checked rows.
     */
    fun replaceGeneratedItems(drafts: List<ShoppingDraft>): Completable =
        shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val current = entities.map { it.toDomain() }
            val keep = current.filter { it.source == ShoppingSource.MANUAL || it.checked }
            val oldGenerated = current.filter { it.source != ShoppingSource.MANUAL && !it.checked }
            val oldIdByKey = oldGenerated.associateBy(
                { IngredientNormalizer.normalizeName(it.name) },
                { it.id },
            )
            val rawMerged = ShoppingListLogic.mergeAllIntoList(keep, drafts).list
            val keptIds = keep.map { it.id }.toSet()
            val merged = rawMerged.map { item ->
                if (item.id in keptIds) {
                    item
                } else {
                    val reusedId = oldIdByKey[IngredientNormalizer.normalizeName(item.name)]
                    if (reusedId != null) item.copy(id = reusedId) else item
                }
            }
            val mergedIds = merged.map { it.id }.toSet()
            val removedIds = oldGenerated.map { it.id }.filter { it !in mergedIds }

            val deleteLocal = if (removedIds.isNotEmpty()) {
                shoppingListDao.deleteByIds(removedIds)
            } else {
                Completable.complete()
            }
            val deleteRemote = deleteRemoteIds(removedIds)
            deleteLocal
                .andThen(deleteRemote)
                .andThen(saveAndSyncItems(merged))
        }

    fun toggleChecked(id: String): Completable =
        shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val item = entities.firstOrNull { it.id == id }?.toDomain()
                ?: return@flatMapCompletable Completable.complete()
            saveAndSyncItems(listOf(item.copy(checked = !item.checked)))
        }

    fun adjustQuantity(id: String, delta: Double): Completable =
        shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val item = entities.firstOrNull { it.id == id }?.toDomain()
                ?: return@flatMapCompletable Completable.complete()
            saveAndSyncItems(listOf(item.copy(quantity = max(1.0, item.quantity + delta))))
        }

    fun deleteItem(id: String): Completable =
        shoppingListDao.deleteById(id).andThen(deleteRemoteIds(listOf(id)))

    /**
     * Checks out all checked shopping list items: merges them into local inventory,
     * removes them from the list, and calls Supabase's idempotent `record_purchases` RPC.
     */
    fun checkoutChecked(): Single<Int> =
        Single.zip(
            shoppingListDao.getAllOnce(),
            inventoryDao.getAllOnce(),
        ) { listEntities, invEntities ->
            listEntities.map { it.toDomain() } to invEntities.map { it.toDomain() }
        }.flatMap { (listItems, invItems) ->
            val checked = listItems.filter { it.checked }
            if (checked.isEmpty()) return@flatMap Single.just(0)

            val now = Instant.now().toString()
            val updatedInventory = invItems.toMutableList()
            val touchedInventoryIds = mutableSetOf<String>()
            val rpcByKeyAndLoc = linkedMapOf<Pair<String, String>, PurchaseItemRpcDto>()
            val listIdsByKeyAndLoc = linkedMapOf<Pair<String, String>, MutableList<String>>()

            for (item in checked) {
                val loc = item.category.defaultLocation
                val key = IngredientNormalizer.normalizeName(item.name)
                val idx = updatedInventory.indexOfFirst {
                    IngredientNormalizer.normalizeName(it.name) == key && it.location == loc
                }
                if (idx >= 0) {
                    val existing = updatedInventory[idx]
                    updatedInventory[idx] = existing.copy(quantity = existing.quantity + item.quantity)
                    touchedInventoryIds.add(existing.id)
                } else {
                    val newId = UUID.randomUUID().toString()
                    updatedInventory.add(
                        InventoryItem(
                            id = newId,
                            name = item.name,
                            category = item.category,
                            quantity = item.quantity,
                            lowAt = 1.0,
                            location = loc,
                            staple = false,
                            expiresAt = null,
                            addedAt = now,
                        ),
                    )
                    touchedInventoryIds.add(newId)
                }
                val rpcKey = key to loc.apiValue
                listIdsByKeyAndLoc.getOrPut(rpcKey) { mutableListOf() }.add(item.id)
                val existingRpc = rpcByKeyAndLoc[rpcKey]
                rpcByKeyAndLoc[rpcKey] = if (existingRpc != null) {
                    existingRpc.copy(quantity = existingRpc.quantity + item.quantity)
                } else {
                    PurchaseItemRpcDto(
                        id = UUID.randomUUID().toString(),
                        name = item.name,
                        category = item.category.apiValue,
                        quantity = item.quantity,
                        location = loc.apiValue,
                    )
                }
            }

            // Partition into waves so each record_purchases batch has unique lower(name)
            // and atomically deletes only the shopping_list_items belonging to that wave.
            val waves = mutableListOf<MutableList<PurchaseItemRpcDto>>()
            val waveListIds = mutableListOf<MutableList<String>>()
            val waveNames = mutableListOf<MutableSet<String>>()
            for ((keyLoc, dto) in rpcByKeyAndLoc) {
                val nameKey = keyLoc.first
                val itemIds = listIdsByKeyAndLoc[keyLoc].orEmpty()
                val waveIdx = waveNames.indexOfFirst { nameKey !in it }
                if (waveIdx >= 0) {
                    waves[waveIdx].add(dto)
                    waveListIds[waveIdx].addAll(itemIds)
                    waveNames[waveIdx].add(nameKey)
                } else {
                    waves.add(mutableListOf(dto))
                    waveListIds.add(itemIds.toMutableList())
                    waveNames.add(mutableSetOf(nameKey))
                }
            }

            val checkedIds = checked.map { it.id }
            val session = tokenStore.currentSession()
            val canSync = session != null && !session.isDemoMode
            val touchedEntities = updatedInventory
                .filter { it.id in touchedInventoryIds }
                .map { InventoryEntity.fromDomain(it, pendingSync = canSync) }
            val localUpdate = inventoryDao.upsertAll(touchedEntities)
                .andThen(shoppingListDao.deleteByIds(checkedIds))

            val remoteRpc = if (canSync) {
                val expectedUserId = session!!.userId
                val rpcCalls = waves.mapIndexed { index, waveItems ->
                    restService.recordPurchases(
                        RecordPurchasesRpcDto(
                            batchId = UUID.randomUUID().toString(),
                            items = waveItems,
                            listItemIds = waveListIds[index],
                        ),
                    )
                }
                Completable.concat(rpcCalls).andThen(
                    // Reconcile server-generated inventory IDs after record_purchases succeeds.
                    restService.fetchInventory().flatMapCompletable { rows ->
                        if (tokenStore.currentSession()?.userId != expectedUserId) {
                            return@flatMapCompletable Completable.complete()
                        }
                        val entities = rows.map { InventoryEntity.fromDomain(it.toDomain(), pendingSync = false) }
                        inventoryDao.clearAll().andThen(inventoryDao.upsertAll(entities))
                    },
                ).onErrorComplete()
            } else {
                Completable.complete()
            }

            localUpdate.andThen(remoteRpc).toSingleDefault(checked.size)
        }

    fun pushPendingToRemote(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        return shoppingListDao.getAllOnce().flatMapCompletable { entities ->
            val pending = entities.filter { it.pendingSync }
            if (pending.isEmpty()) return@flatMapCompletable Completable.complete()
            val rows = pending.map { it.toDomain().toRow(session.userId) }
            restService.upsertShoppingList(rows = rows)
                .andThen(shoppingListDao.upsertAll(pending.map { it.copy(pendingSync = false) }))
        }
    }

    fun syncFromRemote(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        val expectedUserId = session.userId
        return restService.fetchShoppingList()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                val entities = rows.map { ShoppingListEntity.fromDomain(it.toDomain(), pendingSync = false) }
                shoppingListDao.clearAll().andThen(shoppingListDao.upsertAll(entities))
            }
    }

    private fun saveAndSyncItems(items: List<ShoppingListItem>): Completable {
        if (items.isEmpty()) return Completable.complete()
        val session = tokenStore.currentSession()
        val canSync = session != null && !session.isDemoMode
        val entities = items.map { ShoppingListEntity.fromDomain(it, pendingSync = canSync) }
        return shoppingListDao.upsertAll(entities)
            .andThen(
                if (canSync) {
                    restService.upsertShoppingList(rows = items.map { it.toRow(session!!.userId) })
                        .andThen(shoppingListDao.upsertAll(items.map { ShoppingListEntity.fromDomain(it, pendingSync = false) }))
                        .onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    private fun deleteRemoteIds(ids: List<String>): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode || ids.isEmpty()) return Completable.complete()
        val filter = "in.(${ids.joinToString(",")})"
        return restService.deleteShoppingListById(filter).onErrorComplete()
    }
}
