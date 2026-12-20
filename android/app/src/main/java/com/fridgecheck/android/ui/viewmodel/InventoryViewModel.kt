package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StorageLocation
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.core.Observable
import io.reactivex.rxjava3.subjects.BehaviorSubject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.time.Instant
import java.util.Optional
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.inject.Inject

data class InventoryUiState(
    val items: List<InventoryItem> = emptyList(),
    val totalCount: Int = 0,
    val searchQuery: String = "",
    val selectedLocation: StorageLocation? = null,
    val selectedCategory: Category? = null,
    val showStaplesOnly: Boolean = false,
    val isLoading: Boolean = true,
    val message: String? = null,
    val error: String? = null,
)

/**
 * Inventory ViewModel using RxJava BehaviorSubjects + debounce + combineLatest
 * to reactively filter Room inventory streams by search query, storage location, category, and staple flag.
 */
@HiltViewModel
class InventoryViewModel @Inject constructor(
    private val inventoryRepository: InventoryRepository,
    private val shoppingListRepository: ShoppingListRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val searchSubject = BehaviorSubject.createDefault("")
    private val locationSubject = BehaviorSubject.createDefault<Optional<StorageLocation>>(Optional.empty())
    private val categorySubject = BehaviorSubject.createDefault<Optional<Category>>(Optional.empty())
    private val staplesOnlySubject = BehaviorSubject.createDefault(false)

    private val _uiState = MutableStateFlow(InventoryUiState())
    val uiState: StateFlow<InventoryUiState> = _uiState.asStateFlow()

    init {
        val debouncedSearch = searchSubject
            .debounce(200, TimeUnit.MILLISECONDS, schedulers.computation())
            .map { it.trim().lowercase() }
            .distinctUntilChanged()
            .startWithItem("")

        Observable.combineLatest(
            inventoryRepository.observeInventory().toObservable(),
            debouncedSearch,
            locationSubject,
            categorySubject,
            staplesOnlySubject,
        ) { allItems, query, locationOpt, categoryOpt, staplesOnly ->
            val loc = locationOpt.orElse(null)
            val cat = categoryOpt.orElse(null)
            val filtered = allItems.filter { item ->
                val matchesQuery = query.isEmpty() ||
                    item.name.lowercase().contains(query) ||
                    item.category.label.lowercase().contains(query)
                val matchesLoc = loc == null || item.location == loc
                val matchesCat = cat == null || item.category == cat
                val matchesStaple = !staplesOnly || item.staple
                matchesQuery && matchesLoc && matchesCat && matchesStaple
            }.sortedWith(compareBy<InventoryItem> { it.quantity <= 0.0 }.thenBy { it.name.lowercase() })

            Triple(filtered, allItems.size, Triple(loc, cat, staplesOnly))
        }
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { (filtered, total, filters) ->
                    _uiState.update {
                        it.copy(
                            items = filtered,
                            totalCount = total,
                            selectedLocation = filters.first,
                            selectedCategory = filters.second,
                            showStaplesOnly = filters.third,
                            isLoading = false,
                        )
                    }
                },
                { err ->
                    _uiState.update { it.copy(isLoading = false, error = ApiErrorParser.parse(err)) }
                },
            )
            .track()
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
        searchSubject.onNext(query)
    }

    fun selectLocation(location: StorageLocation?) {
        locationSubject.onNext(Optional.ofNullable(location))
    }

    fun selectCategory(category: Category?) {
        categorySubject.onNext(Optional.ofNullable(category))
    }

    fun toggleStaplesOnly() {
        staplesOnlySubject.onNext(!(staplesOnlySubject.value ?: false))
    }

    fun saveItem(
        id: String?,
        name: String,
        category: Category,
        quantity: Double,
        lowAt: Double,
        location: StorageLocation,
        staple: Boolean,
        expiresAt: String?,
    ) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) {
            _uiState.update { it.copy(error = "Item name cannot be empty.") }
            return
        }
        val item = InventoryItem(
            id = id ?: UUID.randomUUID().toString(),
            name = trimmed,
            category = category,
            quantity = quantity.coerceAtLeast(0.0),
            lowAt = lowAt.coerceAtLeast(0.0),
            location = location,
            staple = staple,
            expiresAt = expiresAt?.takeIf { it.isNotBlank() },
            addedAt = Instant.now().toString(),
        )
        val op = if (id == null) {
            inventoryRepository.addOrMergeItem(item)
        } else {
            inventoryRepository.updateItem(item)
        }
        op.subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Saved $trimmed") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun adjustQuantity(id: String, delta: Double) {
        inventoryRepository.adjustQuantity(id, delta)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {},
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun deleteItem(id: String) {
        inventoryRepository.deleteItem(id)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Item removed") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun addItemToShoppingList(item: InventoryItem) {
        shoppingListRepository.addOrMerge(
            ShoppingDraft(
                name = item.name,
                category = item.category,
                quantity = maxOf(1.0, item.lowAt + 1.0 - item.quantity),
                source = ShoppingSource.RESTOCK,
                reason = "Restock from fridge",
            ),
        )
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Added ${item.name} to shopping list") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }
}
