package com.fridgecheck.android

import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.StorageLocation
import com.fridgecheck.android.ui.viewmodel.InventoryViewModel
import com.fridgecheck.android.util.SchedulerProvider
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Scheduler
import io.reactivex.rxjava3.schedulers.Schedulers
import io.reactivex.rxjava3.schedulers.TestScheduler
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.mockito.kotlin.any
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import java.util.concurrent.TimeUnit

class InventoryViewModelTest {

    private lateinit var inventoryRepository: InventoryRepository
    private lateinit var shoppingListRepository: ShoppingListRepository
    private lateinit var computationScheduler: TestScheduler
    private lateinit var viewModel: InventoryViewModel

    private val sampleItems = listOf(
        InventoryItem("1", "Whole Milk", Category.DAIRY, 1.0, 1.0, StorageLocation.FRIDGE, true, null, "2026-12-20T00:00:00Z"),
        InventoryItem("2", "Frozen Peas", Category.FROZEN, 2.0, 1.0, StorageLocation.FREEZER, false, null, "2026-12-20T00:00:00Z"),
        InventoryItem("3", "Jasmine Rice", Category.PANTRY, 1.0, 1.0, StorageLocation.PANTRY, true, null, "2026-12-20T00:00:00Z"),
    )

    @Before
    fun setUp() {
        inventoryRepository = mock()
        shoppingListRepository = mock()
        computationScheduler = TestScheduler()

        whenever(inventoryRepository.observeInventory()).thenReturn(Flowable.just(sampleItems))
        whenever(inventoryRepository.addOrMergeItem(any())).thenReturn(Completable.complete())
        whenever(shoppingListRepository.addOrMerge(any())).thenReturn(Completable.complete())

        val schedulers = object : SchedulerProvider {
            override fun io(): Scheduler = Schedulers.trampoline()
            override fun computation(): Scheduler = computationScheduler
            override fun ui(): Scheduler = Schedulers.trampoline()
        }

        viewModel = InventoryViewModel(inventoryRepository, shoppingListRepository, schedulers)
    }

    @Test
    fun debouncedSearchFiltersInventoryReactively() {
        assertEquals(3, viewModel.uiState.value.items.size)

        viewModel.onSearchQueryChange("milk")
        // Before 200ms debounce window elapses, previous filter holds
        computationScheduler.advanceTimeBy(100, TimeUnit.MILLISECONDS)
        assertEquals(3, viewModel.uiState.value.items.size)

        // After debounce window elapses, stream filters down to Whole Milk
        computationScheduler.advanceTimeBy(150, TimeUnit.MILLISECONDS)
        assertEquals(listOf("Whole Milk"), viewModel.uiState.value.items.map { it.name })
    }

    @Test
    fun locationAndStapleFiltersCombineCleanly() {
        viewModel.selectLocation(StorageLocation.FREEZER)
        assertEquals(listOf("Frozen Peas"), viewModel.uiState.value.items.map { it.name })

        viewModel.selectLocation(null)
        viewModel.toggleStaplesOnly()
        assertEquals(listOf("Jasmine Rice", "Whole Milk"), viewModel.uiState.value.items.map { it.name })
    }
}
