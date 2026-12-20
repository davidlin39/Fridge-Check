package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.BuildConfig
import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.AuthRepository
import com.fridgecheck.android.data.repository.MealRepository
import com.fridgecheck.android.data.repository.SyncRepository
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.UserSession
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject

data class SettingsUiState(
    val session: UserSession? = null,
    val dietaryPrefs: DietaryPrefs = DietaryPrefs(),
    val apiBaseUrl: String = BuildConfig.API_BASE_URL,
    val supabaseConfigured: Boolean = false,
    val isSyncing: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val mealRepository: MealRepository,
    private val syncRepository: SyncRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val _uiState = MutableStateFlow(
        SettingsUiState(
            session = authRepository.currentSession(),
            supabaseConfigured = authRepository.isSupabaseConfigured(),
        ),
    )
    val uiState: StateFlow<SettingsUiState> = _uiState.asStateFlow()

    init {
        authRepository.sessionStream
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe { opt -> _uiState.update { it.copy(session = opt.orElse(null)) } }
            .track()

        mealRepository.observeDietaryPrefs()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { prefs -> _uiState.update { it.copy(dietaryPrefs = prefs) } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun toggleDietaryTag(tag: String) {
        val current = _uiState.value.dietaryPrefs
        val updatedTags = if (tag in current.tags) {
            current.tags - tag
        } else {
            current.tags + tag
        }
        saveDietary(current.copy(tags = updatedTags))
    }

    fun setMaxMinutes(minutes: Int?) {
        val current = _uiState.value.dietaryPrefs
        saveDietary(current.copy(maxMinutes = minutes))
    }

    private fun saveDietary(prefs: DietaryPrefs) {
        mealRepository.saveDietaryPrefs(prefs)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(message = "Dietary preferences saved") } },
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
                { _uiState.update { it.copy(isSyncing = false, message = "Cloud sync complete") } },
                { err -> _uiState.update { it.copy(isSyncing = false, error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun signOut() {
        authRepository.signOut()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {},
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun clearBanner() {
        _uiState.update { it.copy(message = null, error = null) }
    }
}
