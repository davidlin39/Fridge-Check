package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.MealRepository
import com.fridgecheck.android.data.repository.ScanRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.data.repository.SyncRepository
import com.fridgecheck.android.domain.logic.CookableSuggestion
import com.fridgecheck.android.domain.logic.ExpiringItem
import com.fridgecheck.android.domain.logic.InventoryLogic
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.RestockSuggestion
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.logic.ShoppingListLogic
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.domain.model.StockStatus
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.core.Flowable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject

data class HomeUiState(
    val totalInStock: Int = 0,
    val lowStockCount: Int = 0,
    val outOfStockCount: Int = 0,
    val shoppingRemainingCount: Int = 0,
    val expiringSoon: List<ExpiringItem> = emptyList(),
    val restockSuggestions: List<RestockSuggestion> = emptyList(),
    val cookableMeals: List<CookableSuggestion> = emptyList(),
    val categoryBreakdown: List<Pair<Category, Int>> = emptyList(),
    val recentScanCount: Int = 0,
    val isSyncing: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

@HiltViewModel
class HomeViewModel @Inject constructor(
    private val inventoryRepository: InventoryRepository,
    private val shoppingListRepository: ShoppingListRepository,
    private val mealRepository: MealRepository,
    private val scanRepository: ScanRepository,
    private val syncRepository: SyncRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val _uiState = MutableStateFlow(HomeUiState())
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    init {
        Flowable.combineLatest(
            inventoryRepository.observeInventory(),
            shoppingListRepository.observeShoppingList(),
            mealRepository.observeSavedRecipes(),
            mealRepository.observeDietaryPrefs(),
            scanRepository.observeScans(),
        ) { inventory, shoppingList, savedRecipes, dietary, scans ->
            val onListKeys = ShoppingListLogic.uncheckedNormalizedKeys(shoppingList)
            val restock = InventoryLogic.restockSuggestions(inventory).filter { rec ->
                com.fridgecheck.android.domain.logic.IngredientNormalizer.normalizeIngredient(rec.name) !in onListKeys
            }
            val expiring = InventoryLogic.expiringSoon(inventory, withinDays = 4)
            val allMeals = (savedRecipes + MealPlannerLogic.mealCatalog).distinctBy { it.name.lowercase() }
            val cookable = MealPlannerLogic.rankCookable(allMeals, inventory, dietary).take(4)
            val inStock = inventory.count { InventoryLogic.stockStatus(it) == StockStatus.IN_STOCK }
            val low = inventory.count { InventoryLogic.stockStatus(it) == StockStatus.LOW }
            val out = inventory.count { InventoryLogic.stockStatus(it) == StockStatus.OUT }
            val breakdown = inventory
                .filter { it.quantity > 0.0 }
                .groupBy { it.category }
                .map { (cat, list) -> cat to list.size }
                .sortedByDescending { it.second }

            HomeUiState(
                totalInStock = inStock + low,
                lowStockCount = low,
                outOfStockCount = out,
                shoppingRemainingCount = shoppingList.count { !it.checked },
                expiringSoon = expiring,
                restockSuggestions = restock,
                cookableMeals = cookable,
                categoryBreakdown = breakdown,
                recentScanCount = scans.size,
                isSyncing = _uiState.value.isSyncing,
                message = _uiState.value.message,
                error = _uiState.value.error,
            )
        }
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { state -> _uiState.value = state },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun addRestockToList(suggestion: RestockSuggestion) {
        shoppingListRepository.addOrMerge(
            ShoppingDraft(
                name = suggestion.name,
                category = suggestion.category,
                quantity = suggestion.quantity,
                source = ShoppingSource.RESTOCK,
                reason = suggestion.reason,
            ),
        )
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Added ${suggestion.name} to shopping list") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun syncNow() {
        _uiState.update { it.copy(isSyncing = true, error = null) }
        syncRepository.syncAll()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(isSyncing = false, message = "Synced with cloud") } },
                { err -> _uiState.update { it.copy(isSyncing = false, error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }
}
