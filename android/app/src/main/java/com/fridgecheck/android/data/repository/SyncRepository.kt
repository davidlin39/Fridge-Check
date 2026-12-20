package com.fridgecheck.android.data.repository

import com.fridgecheck.android.data.local.TokenStore
import io.reactivex.rxjava3.core.Completable
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Coordinates cross-device synchronization between Supabase PostgREST and local Room cache.
 */
@Singleton
class SyncRepository @Inject constructor(
    private val inventoryRepository: InventoryRepository,
    private val shoppingListRepository: ShoppingListRepository,
    private val mealRepository: MealRepository,
    private val scanRepository: ScanRepository,
    private val tokenStore: TokenStore,
) {
    fun syncAll(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()

        return Completable.mergeDelayError(
            listOf(
                inventoryRepository.pushPendingToRemote().andThen(inventoryRepository.syncFromRemote()),
                shoppingListRepository.pushPendingToRemote().andThen(shoppingListRepository.syncFromRemote()),
                mealRepository.syncFromRemote(),
                scanRepository.syncFromRemote(),
            ),
        )
    }
}
