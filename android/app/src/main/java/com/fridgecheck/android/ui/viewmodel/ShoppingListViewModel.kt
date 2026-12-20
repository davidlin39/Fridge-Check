package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.MealRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.domain.logic.InventoryLogic
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.logic.ShoppingListLogic
import com.fridgecheck.android.domain.logic.ShoppingSection
import com.fridgecheck.android.domain.logic.SubstitutionEngine
import com.fridgecheck.android.domain.logic.SubstitutionSuggestion
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.core.Flowable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject

data class ShoppingListUiState(
    val sections: List<ShoppingSection> = emptyList(),
    val uncheckedCount: Int = 0,
    val checkedCount: Int = 0,
    val restockCount: Int = 0,
    val isCheckingOut: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

@HiltViewModel
class ShoppingListViewModel @Inject constructor(
    private val shoppingListRepository: ShoppingListRepository,
    private val inventoryRepository: InventoryRepository,
    private val mealRepository: MealRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val _uiState = MutableStateFlow(ShoppingListUiState())
    val uiState: StateFlow<ShoppingListUiState> = _uiState.asStateFlow()

    init {
        Flowable.combineLatest(
            shoppingListRepository.observeShoppingList(),
            inventoryRepository.observeInventory(),
        ) { list, inventory ->
            val sections = ShoppingListLogic.groupByCategory(list)
            val restock = InventoryLogic.restockSuggestions(inventory)
            val onListKeys = ShoppingListLogic.uncheckedNormalizedKeys(list)
            val pendingRestocks = restock.count {
                com.fridgecheck.android.domain.logic.IngredientNormalizer.normalizeIngredient(it.name) !in onListKeys
            }
            ShoppingListUiState(
                sections = sections,
                uncheckedCount = list.count { !it.checked },
                checkedCount = list.count { it.checked },
                restockCount = pendingRestocks,
                isCheckingOut = _uiState.value.isCheckingOut,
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

    fun addManualItem(name: String, category: Category, quantity: Double = 1.0) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return
        shoppingListRepository.addOrMerge(
            ShoppingDraft(
                name = trimmed,
                category = category,
                quantity = quantity.coerceAtLeast(1.0),
                source = ShoppingSource.MANUAL,
                reason = "Added manually",
            ),
        )
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Added $trimmed") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun toggleChecked(id: String) {
        shoppingListRepository.toggleChecked(id)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe({}, { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } })
            .track()
    }

    fun adjustQuantity(id: String, delta: Double) {
        shoppingListRepository.adjustQuantity(id, delta)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe({}, { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } })
            .track()
    }

    fun deleteItem(id: String) {
        shoppingListRepository.deleteItem(id)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Item removed") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun checkoutChecked() {
        _uiState.update { it.copy(isCheckingOut = true, error = null) }
        shoppingListRepository.checkoutChecked()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { count ->
                    _uiState.update {
                        it.copy(
                            isCheckingOut = false,
                            message = if (count > 0) {
                                "Checked out $count items and added them to your fridge!"
                            } else {
                                "Check off items first to move them to your fridge."
                            },
                        )
                    }
                },
                { err ->
                    _uiState.update { it.copy(isCheckingOut = false, error = ApiErrorParser.parse(err)) }
                },
            )
            .track()
    }

    fun autoFillRestockAndPlan() {
        Flowable.zip(
            inventoryRepository.observeInventory().take(1),
            mealRepository.observeMealPlans().take(1),
        ) { inventory, plans ->
            val restock = InventoryLogic.restockSuggestions(inventory)
            val currentWeek = MealPlannerLogic.weekStartMonday()
            val plan = plans.firstOrNull { it.weekStart == currentWeek }
            if (plan != null) {
                MealPlannerLogic.generatePlanList(plan, inventory, restock)
            } else {
                restock.map { rec ->
                    ShoppingDraft(
                        name = rec.name,
                        category = rec.category,
                        quantity = rec.quantity,
                        source = ShoppingSource.RESTOCK,
                        reason = rec.reason,
                    )
                }
            }
        }
            .firstOrError()
            .flatMapCompletable { drafts ->
                if (drafts.isEmpty()) {
                    CompletableEmptyNotification()
                } else {
                    shoppingListRepository.addAllDrafts(drafts)
                }
            }
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Updated list with low staples & planned meals") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun substitutionsFor(item: ShoppingListItem): List<SubstitutionSuggestion> =
        SubstitutionEngine.suggestionsFor(item.name)

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }

    private fun CompletableEmptyNotification() = io.reactivex.rxjava3.core.Completable.complete()
}
