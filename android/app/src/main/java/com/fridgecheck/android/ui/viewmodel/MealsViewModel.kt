package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.MealRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.domain.logic.CookableFilter
import com.fridgecheck.android.domain.logic.CookableSuggestion
import com.fridgecheck.android.domain.logic.InventoryLogic
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.MissingIngredient
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.fridgecheck.android.domain.model.MealSlot
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.core.Observable
import io.reactivex.rxjava3.subjects.BehaviorSubject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.time.Instant
import java.util.UUID
import javax.inject.Inject

data class MealsUiState(
    val suggestions: List<CookableSuggestion> = emptyList(),
    val savedRecipes: List<Meal> = emptyList(),
    val inventory: List<InventoryItem> = emptyList(),
    val dietaryPrefs: DietaryPrefs = DietaryPrefs(),
    val selectedFilter: CookableFilter = CookableFilter.ALL,
    val selectedWeekStart: String = MealPlannerLogic.weekStartMonday(),
    val activePlan: MealPlan? = null,
    val generatedMeal: Meal? = null,
    val isGenerating: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

@HiltViewModel
class MealsViewModel @Inject constructor(
    private val mealRepository: MealRepository,
    private val inventoryRepository: InventoryRepository,
    private val shoppingListRepository: ShoppingListRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val filterSubject = BehaviorSubject.createDefault(CookableFilter.ALL)
    private val weekSubject = BehaviorSubject.createDefault(MealPlannerLogic.weekStartMonday())

    private val _uiState = MutableStateFlow(MealsUiState())
    val uiState: StateFlow<MealsUiState> = _uiState.asStateFlow()

    init {
        Observable.combineLatest(
            inventoryRepository.observeInventory().toObservable(),
            mealRepository.observeSavedRecipes().toObservable(),
            mealRepository.observeMealPlans().toObservable(),
            mealRepository.observeDietaryPrefs().toObservable(),
            filterSubject,
            weekSubject,
        ) { inventory, saved, plans, dietary, filter, weekStart ->
            val allMeals = (saved + MealPlannerLogic.mealCatalog).distinctBy { it.name.lowercase() }
            val suggestions = MealPlannerLogic.rankCookable(allMeals, inventory, dietary, filter)
            val activePlan = plans.firstOrNull { it.weekStart == weekStart }
            MealsUiState(
                suggestions = suggestions,
                savedRecipes = saved,
                inventory = inventory,
                dietaryPrefs = dietary,
                selectedFilter = filter,
                selectedWeekStart = weekStart,
                activePlan = activePlan,
                generatedMeal = _uiState.value.generatedMeal,
                isGenerating = _uiState.value.isGenerating,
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

    fun selectFilter(filter: CookableFilter) {
        filterSubject.onNext(filter)
    }

    fun shiftWeek(weeks: Int) {
        val next = MealPlannerLogic.shiftWeek(_uiState.value.selectedWeekStart, weeks)
        weekSubject.onNext(next)
    }

    fun compareMeal(meal: Meal): List<MissingIngredient> =
        MealPlannerLogic.compareMealToInventory(meal, _uiState.value.inventory)

    fun generateAiRecipe(prompt: String, servings: Int, maxMinutes: Int?) {
        val trimmed = prompt.trim()
        if (trimmed.isEmpty()) {
            _uiState.update { it.copy(error = "Describe a dish or ingredients to generate a recipe.") }
            return
        }
        _uiState.update { it.copy(isGenerating = true, error = null, message = null) }
        mealRepository.generateAiRecipe(
            request = trimmed,
            servings = servings,
            dietary = _uiState.value.dietaryPrefs.tags,
            maxMinutes = maxMinutes ?: _uiState.value.dietaryPrefs.maxMinutes,
        )
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { meal ->
                    _uiState.update {
                        it.copy(
                            isGenerating = false,
                            generatedMeal = meal,
                            message = "Generated \"${meal.name}\"",
                        )
                    }
                },
                { err ->
                    _uiState.update {
                        it.copy(isGenerating = false, error = ApiErrorParser.parse(err))
                    }
                },
            )
            .track()
    }

    fun saveRecipe(meal: Meal) {
        mealRepository.saveRecipe(meal)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Saved \"${meal.name}\"") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun addMissingIngredientsToList(meal: Meal) {
        val missing = MealPlannerLogic.compareMealToInventory(meal, _uiState.value.inventory)
            .filter { !it.covered && !it.ingredient.optional }
            .map { row ->
                ShoppingDraft(
                    name = row.ingredient.name,
                    category = row.ingredient.category,
                    quantity = row.missing,
                    source = ShoppingSource.MEAL,
                    reason = "For ${meal.name}",
                    contributions = listOf(meal.name),
                )
            }
        if (missing.isEmpty()) {
            _uiState.update { it.copy(message = "You already have all ingredients for ${meal.name}!") }
            return
        }
        shoppingListRepository.addAllDrafts(missing)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Added ${missing.size} ingredients for ${meal.name}") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun addMealToPlan(meal: Meal, day: Int, slot: MealSlot, servings: Int = meal.servings) {
        val weekStart = _uiState.value.selectedWeekStart
        val now = Instant.now().toString()
        val basePlan = _uiState.value.activePlan ?: MealPlan(
            id = UUID.randomUUID().toString(),
            weekStart = weekStart,
            entries = emptyList(),
            createdAt = now,
            updatedAt = now,
        )
        val updated = MealPlannerLogic.upsertPlanEntry(basePlan, day, slot, meal, servings)
        mealRepository.saveMealPlan(updated)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {
                    val dayLabel = MealPlannerLogic.dayLabels.getOrElse(day) { "Day" }
                    _uiState.update { it.copy(message = "Planned ${meal.name} for $dayLabel ${slot.label}") }
                },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun removePlanEntry(entryId: String) {
        val plan = _uiState.value.activePlan ?: return
        val updated = plan.copy(
            entries = plan.entries.filterNot { it.id == entryId },
            updatedAt = Instant.now().toString(),
        )
        mealRepository.saveMealPlan(updated)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Removed from meal plan") } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun markEntryCooked(entry: MealPlanEntry) {
        val plan = _uiState.value.activePlan ?: return
        mealRepository.markEntryCooked(plan, entry)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { deductedCount ->
                    _uiState.update {
                        it.copy(
                            message = "Marked ${entry.meal.name} as cooked ($deductedCount inventory items updated)",
                        )
                    }
                },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun generateShoppingListFromPlan() {
        val plan = _uiState.value.activePlan
        if (plan == null || plan.entries.none { it.cookedAt == null }) {
            _uiState.update { it.copy(error = "Add at least one meal to this week's plan first.") }
            return
        }
        val inventory = _uiState.value.inventory
        val restock = InventoryLogic.restockSuggestions(inventory)
        val drafts = MealPlannerLogic.generatePlanList(plan, inventory, restock)

        shoppingListRepository.replaceGeneratedItems(drafts)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {
                    _uiState.update {
                        it.copy(message = "Generated ${drafts.size} shopping list items from your weekly plan!")
                    }
                },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }
}
