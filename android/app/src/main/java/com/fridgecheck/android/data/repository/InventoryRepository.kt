package com.fridgecheck.android.data.repository

import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.repository.RowMappers.toDomain
import com.fridgecheck.android.data.repository.RowMappers.toRow
import com.fridgecheck.android.domain.logic.IngredientNormalizer
import com.fridgecheck.android.domain.model.InventoryItem
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Single
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.max

/**
 * Offline-first Inventory repository: writes immediately to Room and syncs asynchronously
 * with Supabase PostgREST when authenticated.
 */
@Singleton
class InventoryRepository @Inject constructor(
    private val inventoryDao: InventoryDao,
    private val restService: SupabaseRestService,
    private val tokenStore: TokenStore,
) {
    fun observeInventory(): Flowable<List<InventoryItem>> =
        inventoryDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    fun getInventoryOnce(): Single<List<InventoryItem>> =
        inventoryDao.getAllOnce().map { entities -> entities.map { it.toDomain() } }

    fun addOrMergeItem(draft: InventoryItem): Completable =
        inventoryDao.getAllOnce().flatMapCompletable { existing ->
            val key = IngredientNormalizer.normalizeName(draft.name)
            val match = existing.firstOrNull {
                IngredientNormalizer.normalizeName(it.name) == key &&
                    it.location == draft.location.apiValue
            }
            val itemToSave = if (match != null) {
                match.toDomain().copy(
                    quantity = match.quantity + draft.quantity,
                    category = draft.category,
                    expiresAt = draft.expiresAt ?: match.expiresAt,
                    staple = match.staple || draft.staple,
                )
            } else {
                draft.copy(
                    id = draft.id.ifBlank { UUID.randomUUID().toString() },
                    name = draft.name.trim(),
                    addedAt = draft.addedAt.ifBlank { Instant.now().toString() },
                )
            }
            saveAndSync(itemToSave)
        }

    fun updateItem(item: InventoryItem): Completable = saveAndSync(item)

    fun adjustQuantity(id: String, delta: Double): Completable =
        inventoryDao.getById(id).flatMapCompletable { entity ->
            val updated = entity.toDomain().copy(quantity = max(0.0, entity.quantity + delta))
            saveAndSync(updated)
        }

    fun deleteItem(id: String): Completable =
        inventoryDao.deleteById(id).andThen(deleteRemoteIfSignedIn(id))

    fun syncFromRemote(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        val expectedUserId = session.userId
        return restService.fetchInventory()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                val entities = rows.map { InventoryEntity.fromDomain(it.toDomain(), pendingSync = false) }
                inventoryDao.clearAll().andThen(inventoryDao.upsertAll(entities))
            }
    }

    fun pushPendingToRemote(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        return inventoryDao.getAllOnce().flatMapCompletable { entities ->
            val pending = entities.filter { it.pendingSync }
            if (pending.isEmpty()) return@flatMapCompletable Completable.complete()
            val rows = pending.map { it.toDomain().toRow(session.userId) }
            restService.upsertInventory(rows = rows)
                .andThen(inventoryDao.upsertAll(pending.map { it.copy(pendingSync = false) }))
        }
    }

    private fun saveAndSync(item: InventoryItem): Completable {
        val session = tokenStore.currentSession()
        val canSync = session != null && !session.isDemoMode
        return inventoryDao.upsert(InventoryEntity.fromDomain(item, pendingSync = canSync))
            .andThen(
                if (canSync) {
                    restService.upsertInventory(rows = listOf(item.toRow(session!!.userId)))
                        .andThen(inventoryDao.upsert(InventoryEntity.fromDomain(item, pendingSync = false)))
                        .onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    private fun deleteRemoteIfSignedIn(id: String): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        return restService.deleteInventoryById("eq.$id").onErrorComplete()
    }
}
