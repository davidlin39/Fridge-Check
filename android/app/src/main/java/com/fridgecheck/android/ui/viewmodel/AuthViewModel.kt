package com.fridgecheck.android.ui.viewmodel

import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.repository.AuthRepository
import com.fridgecheck.android.data.repository.SignUpResult
import com.fridgecheck.android.data.repository.SyncRepository
import com.fridgecheck.android.domain.model.UserSession
import com.fridgecheck.android.util.SchedulerProvider
import dagger.hilt.android.lifecycle.HiltViewModel
import io.reactivex.rxjava3.disposables.Disposable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject

data class AuthUiState(
    val session: UserSession? = null,
    val isLoading: Boolean = false,
    val isSyncing: Boolean = false,
    val isSupabaseConfigured: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
)

@HiltViewModel
class AuthViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val syncRepository: SyncRepository,
    private val schedulers: SchedulerProvider,
) : BaseRxViewModel() {

    private val _uiState = MutableStateFlow(
        AuthUiState(
            session = authRepository.currentSession(),
            isSupabaseConfigured = authRepository.isSupabaseConfigured(),
        ),
    )
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()
    private var syncDisposable: Disposable? = null

    init {
        authRepository.sessionStream
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { opt ->
                    val session = opt.orElse(null)
                    _uiState.update { it.copy(session = session) }
                    if (session != null && !session.isDemoMode) {
                        syncNow()
                    }
                },
                { err ->
                    _uiState.update { it.copy(error = ApiErrorParser.parse(err)) }
                },
            )
            .track()
    }

    fun signIn(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(error = "Enter your email and password.") }
            return
        }
        _uiState.update { it.copy(isLoading = true, error = null, notice = null) }
        authRepository.signIn(email, password)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _ ->
                    _uiState.update { it.copy(isLoading = false, error = null) }
                },
                { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = ApiErrorParser.parse(err, "Sign in failed."))
                    }
                },
            )
            .track()
    }

    fun signUp(email: String, password: String) {
        if (email.isBlank() || password.length < 6) {
            _uiState.update { it.copy(error = "Enter a valid email and a password of at least 6 characters.") }
            return
        }
        _uiState.update { it.copy(isLoading = true, error = null, notice = null) }
        authRepository.signUp(email, password)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { result ->
                    when (result) {
                        is SignUpResult.SignedIn -> _uiState.update {
                            it.copy(isLoading = false, error = null)
                        }
                        SignUpResult.ConfirmEmailRequired -> _uiState.update {
                            it.copy(
                                isLoading = false,
                                notice = "Check your inbox — confirm your email to finish signing up.",
                            )
                        }
                    }
                },
                { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = ApiErrorParser.parse(err, "Sign up failed."))
                    }
                },
            )
            .track()
    }

    fun sendPasswordReset(email: String) {
        if (email.isBlank()) {
            _uiState.update { it.copy(error = "Enter your email address first.") }
            return
        }
        _uiState.update { it.copy(isLoading = true, error = null, notice = null) }
        authRepository.sendPasswordReset(email)
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                {
                    _uiState.update {
                        it.copy(
                            isLoading = false,
                            notice = "Password reset link sent — check your email.",
                        )
                    }
                },
                { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = ApiErrorParser.parse(err))
                    }
                },
            )
            .track()
    }

    fun startDemoMode() {
        _uiState.update { it.copy(isLoading = true, error = null, notice = null) }
        authRepository.startDemoMode()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(isLoading = false) } },
                { err -> _uiState.update { it.copy(isLoading = false, error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun syncNow() {
        syncDisposable?.dispose()
        _uiState.update { it.copy(isSyncing = true) }
        syncDisposable = syncRepository.syncAll()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(isSyncing = false) } },
                { _ -> _uiState.update { it.copy(isSyncing = false) } },
            )
            .also { it.track() }
    }

    fun signOut() {
        syncDisposable?.dispose()
        syncDisposable = null
        _uiState.update { it.copy(isSyncing = false) }
        authRepository.signOut()
            .subscribeOn(schedulers.io())
            .observeOn(schedulers.ui())
            .subscribe(
                { _uiState.update { it.copy(session = null, error = null, notice = null) } },
                { err -> _uiState.update { it.copy(error = ApiErrorParser.parse(err)) } },
            )
            .track()
    }

    fun clearMessages() {
        _uiState.update { it.copy(error = null, notice = null) }
    }
}
