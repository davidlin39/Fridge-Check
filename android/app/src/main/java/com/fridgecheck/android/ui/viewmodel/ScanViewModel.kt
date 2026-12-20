package com.fridgecheck.android.ui.viewmodel

import android.net.Uri
import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.InventoryRepository
import com.fridgecheck.android.data.repository.MealRepository
import com.fridgecheck.android.data.repository.ScanRepository
import com.fridgecheck.android.data.repository.ShoppingListRepository
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.ShoppingDraft
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.ScanRecord
import com.fridgecheck.android.domain.model.ScannedRecipe
import com.fridgecheck.android.domain.model.ShoppingSource
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.core.Completable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.time.Instant
import java.util.UUID
import javax.inject.Inject

enum class ScanMode {
    FRIDGE,
    RECIPE,
}

data class ScanUiState(
    val mode: ScanMode = ScanMode.FRIDGE,
    val selectedUris: List<Uri> = emptyList(),
    val isScanning: Boolean = false,
    val isSaving: Boolean = false,
    val detections: List<DetectedItem> = emptyList(),
    val scannedRecipe: ScannedRecipe? = null,
    val scanHistory: List<ScanRecord> = emptyList(),
    val lastSource: String = "library",
    val message: String? = null,
    val error: String? = null,
)

@HiltViewModel
class ScanViewModel @Inject constructor(
    private val scanRepository: ScanRepository,
    private val inventoryRepository: InventoryRepository,
    private val mealRepository: MealRepository,
    private val shoppingListRepository: ShoppingListRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val _uiState = MutableStateFlow(ScanUiState())
    val uiState: StateFlow<ScanUiState> = _uiState.asStateFlow()

    init {
        scanRepository.observeScans()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { history -> _uiState.update { it.copy(scanHistory = history) } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun setMode(mode: ScanMode) {
        _uiState.update {
            it.copy(mode = mode, error = null, message = null)
        }
    }

    fun onImagesSelected(uris: List<Uri>, source: String) {
        if (uris.isEmpty()) return
        _uiState.update {
            it.copy(
                selectedUris = uris.take(4),
                lastSource = source,
                detections = emptyList(),
                scannedRecipe = null,
                error = null,
                message = null,
            )
        }
        runScan()
    }

    fun runScan() {
        val state = _uiState.value
        if (state.selectedUris.isEmpty()) {
            _uiState.update { it.copy(error = "Capture or choose a photo first.") }
            return
        }
        _uiState.update { it.copy(isScanning = true, error = null, message = null) }

        when (state.mode) {
            ScanMode.FRIDGE -> {
                scanRepository.scanFridgePhotos(state.selectedUris)
                    .subscribeOn(schedulers.io())
                    .observeOn(schedulers.ui())
                    .subscribe(
                        { items ->
                            _uiState.update {
                                it.copy(
                                    isScanning = false,
                                    detections = items,
                                    message = if (items.isEmpty()) "No grocery items detected — try a clearer photo." else null,
                                )
                            }
                        },
                        { err ->
                            _uiState.update {
                                it.copy(isScanning = false, error = ApiErrorParser.parse(err))
                            }
                        },
                    )
                    .track()
            }
            ScanMode.RECIPE -> {
                scanRepository.scanRecipePhotos(state.selectedUris)
                    .subscribeOn(schedulers.io())
                    .observeOn(schedulers.ui())
                    .subscribe(
                        { recipe ->
                            _uiState.update {
                                it.copy(
                                    isScanning = false,
                                    scannedRecipe = recipe,
                                    message = "Extracted \"${recipe.meal.name}\" (${recipe.meal.ingredients.size} ingredients)",
                                )
                            }
                        },
                        { err ->
                            _uiState.update {
                                it.copy(isScanning = false, error = ApiErrorParser.parse(err))
                            }
                        },
                    )
                    .track()
            }
        }
    }

    fun updateDetectionQuantity(index: Int, delta: Double) {
        _uiState.update { state ->
            val updated = state.detections.mapIndexed { i, item ->
                if (i == index) {
                    val current = item.quantity ?: 1.0
                    item.copy(
                        quantity = (current + delta).coerceAtLeast(0.5),
                        requiresConfirmation = false,
                    )
                } else {
                    item
                }
            }
            state.copy(detections = updated)
        }
    }

    fun removeDetection(index: Int) {
        _uiState.update { state ->
            state.copy(detections = state.detections.filterIndexed { i, _ -> i != index })
        }
    }

    fun confirmDetectionsToInventory() {
        val detections = _uiState.value.detections
        if (detections.isEmpty()) return
        _uiState.update { it.copy(isSaving = true, error = null) }

        val now = Instant.now().toString()
        val addOps = detections.map { d ->
            inventoryRepository.addOrMergeItem(
                InventoryItem(
                    id = UUID.randomUUID().toString(),
                    name = d.name,
                    category = d.category,
                    quantity = d.quantity ?: 1.0,
                    lowAt = 1.0,
                    location = d.location ?: d.category.defaultLocation,
                    staple = false,
                    expiresAt = null,
                    addedAt = now,
                ),
            )
        }

        Completable.concat(addOps)
            .andThen(scanRepository.recordScan(_uiState.value.lastSource, detections))
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {
                    _uiState.update {
                        it.copy(
                            isSaving = false,
                            detections = emptyList(),
                            selectedUris = emptyList(),
                            message = "Added ${detections.size} scanned items to your fridge!",
                        )
                    }
                },
                { err ->
                    _uiState.update { it.copy(isSaving = false, error = ApiErrorParser.parse(err)) }
                },
            )
            .track()
    }

    fun saveScannedRecipeAndAddMissing(addMissingToList: Boolean) {
        val scanned = _uiState.value.scannedRecipe ?: return
        _uiState.update { it.copy(isSaving = true, error = null) }

        val saveRecipeOp = mealRepository.saveRecipe(scanned.meal)
        val pipeline = if (addMissingToList) {
            saveRecipeOp.andThen(
                inventoryRepository.getInventoryOnce().flatMapCompletable { inv ->
                    val missing = MealPlannerLogic.compareMealToInventory(scanned.meal, inv)
                        .filter { !it.covered }
                        .map { row ->
                            ShoppingDraft(
                                name = row.ingredient.name,
                                category = row.ingredient.category,
                                quantity = row.missing,
                                source = ShoppingSource.MEAL,
                                reason = "For ${scanned.meal.name}",
                                contributions = listOf(scanned.meal.name),
                            )
                        }
                    shoppingListRepository.addAllDrafts(missing)
                },
            )
        } else {
            saveRecipeOp
        }

        pipeline
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {
                    _uiState.update {
                        it.copy(
                            isSaving = false,
                            scannedRecipe = null,
                            selectedUris = emptyList(),
                            message = if (addMissingToList) {
                                "Saved \"${scanned.meal.name}\" and added missing ingredients to your list!"
                            } else {
                                "Saved \"${scanned.meal.name}\" to Meals!"
                            },
                        )
                    }
                },
                { err ->
                    _uiState.update { it.copy(isSaving = false, error = ApiErrorParser.parse(err)) }
                },
            )
            .track()
    }

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }
}
