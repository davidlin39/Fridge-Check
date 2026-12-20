package com.fridgecheck.android

import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.StorageLocation
import com.fridgecheck.android.domain.model.UserSession
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Single
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever

class InventoryRepositoryTest {

    private lateinit var dao: InventoryDao
    private lateinit var restService: SupabaseRestService
    private lateinit var tokenStore: TokenStore
    private lateinit var repository: InventoryRepository

    @Before
    fun setUp() {
        dao = mock()
        restService = mock()
        tokenStore = mock()
        whenever(dao.upsert(any())).thenReturn(Completable.complete())
        whenever(restService.upsertInventory(any(), any())).thenReturn(Completable.complete())
        repository = InventoryRepository(dao, restService, tokenStore)
    }

    @Test
    fun addOrMergeItem_mergesQuantityWhenNameAndLocationMatch() {
        val existing = InventoryEntity(
            id = "inv-1",
            name = "Whole Milk",
            category = "dairy",
            quantity = 1.0,
            lowAt = 1.0,
            location = "fridge",
            staple = true,
            expiresAt = null,
            addedAt = "2026-12-20T00:00:00Z",
        )
        whenever(dao.getAllOnce()).thenReturn(Single.just(listOf(existing)))
        whenever(tokenStore.currentSession()).thenReturn(
            UserSession("u1", "a@b.com", "tok", "ref", 9999999999L, isDemoMode = false),
        )

        val draft = InventoryItem(
            id = "",
            name = " whole milk ",
            category = Category.DAIRY,
            quantity = 2.0,
            lowAt = 1.0,
            location = StorageLocation.FRIDGE,
            staple = false,
            addedAt = "2026-12-20T01:00:00Z",
        )

        repository.addOrMergeItem(draft).test().assertComplete()

        val captor = argumentCaptor<InventoryEntity>()
        verify(dao, times(2)).upsert(captor.capture())
        assertEquals("inv-1", captor.firstValue.id)
        assertEquals(3.0, captor.firstValue.quantity, 0.001)
        assertEquals(true, captor.firstValue.staple)
    }

    @Test
    fun adjustQuantity_clampsAtZeroOffline() {
        val existing = InventoryEntity(
            id = "inv-2",
            name = "Spinach",
            category = "produce",
            quantity = 1.0,
            lowAt = 1.0,
            location = "fridge",
            staple = false,
            expiresAt = null,
            addedAt = "2026-12-20T00:00:00Z",
        )
        whenever(dao.getById("inv-2")).thenReturn(Single.just(existing))
        whenever(tokenStore.currentSession()).thenReturn(
            UserSession("demo", "demo@fridgecheck.app", "", "", Long.MAX_VALUE, isDemoMode = true),
        )

        repository.adjustQuantity("inv-2", -5.0).test().assertComplete()

        val captor = argumentCaptor<InventoryEntity>()
        verify(dao).upsert(captor.capture())
        assertEquals(0.0, captor.firstValue.quantity, 0.001)
    }
}
