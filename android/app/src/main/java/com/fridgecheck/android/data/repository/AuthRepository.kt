package com.fridgecheck.android.data.repository

import com.fridgecheck.android.BuildConfig
import com.fridgecheck.android.data.local.FridgeCheckDatabase
import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.ScanRecordEntity
import com.fridgecheck.android.data.local.entity.ShoppingListEntity
import com.fridgecheck.android.data.remote.SupabaseAuthService
import com.fridgecheck.android.data.remote.dto.SupabaseAuthRequestDto
import com.fridgecheck.android.data.remote.dto.SupabaseRecoverRequestDto
import com.fridgecheck.android.domain.logic.SeedData
import com.fridgecheck.android.domain.model.UserSession
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Observable
import io.reactivex.rxjava3.core.Single
import java.time.Instant
import java.util.Optional
import javax.inject.Inject
import javax.inject.Singleton

sealed class SignUpResult {
    data class SignedIn(val session: UserSession) : SignUpResult()
    data object ConfirmEmailRequired : SignUpResult()
}

@Singleton
class AuthRepository @Inject constructor(
    private val authService: SupabaseAuthService,
    private val tokenStore: TokenStore,
    private val database: FridgeCheckDatabase,
) {
    val sessionStream: Observable<Optional<UserSession>> = tokenStore.sessionStream

    fun currentSession(): UserSession? = tokenStore.currentSession()

    fun isSupabaseConfigured(): Boolean =
        BuildConfig.SUPABASE_URL.isNotBlank() && BuildConfig.SUPABASE_PUBLISHABLE_KEY.isNotBlank()

    fun signIn(email: String, password: String): Single<UserSession> {
        if (!isSupabaseConfigured()) {
            return Single.error(
                IllegalStateException(
                    "Supabase is not configured. Set FRIDGE_CHECK_SUPABASE_URL and FRIDGE_CHECK_SUPABASE_PUBLISHABLE_KEY in local.properties, or use Interactive Demo.",
                ),
            )
        }
        return authService.signInWithPassword(body = SupabaseAuthRequestDto(email.trim(), password))
            .map { resp ->
                val token = resp.accessToken
                    ?: throw IllegalStateException("No access token returned by Supabase.")
                val userId = resp.user?.id
                    ?: throw IllegalStateException("No user ID returned by Supabase.")
                val expiresAt = resp.expiresAt
                    ?: (Instant.now().epochSecond + (resp.expiresIn ?: 3600L))
                UserSession(
                    userId = userId,
                    email = resp.user.email ?: email.trim(),
                    accessToken = token,
                    refreshToken = resp.refreshToken.orEmpty(),
                    expiresAtEpochSeconds = expiresAt,
                    isDemoMode = false,
                )
            }
            .doOnSuccess { session -> tokenStore.saveSession(session) }
    }

    fun signUp(email: String, password: String): Single<SignUpResult> {
        if (!isSupabaseConfigured()) {
            return Single.error(
                IllegalStateException(
                    "Supabase is not configured. Set FRIDGE_CHECK_SUPABASE_URL and FRIDGE_CHECK_SUPABASE_PUBLISHABLE_KEY in local.properties, or use Interactive Demo.",
                ),
            )
        }
        return authService.signUp(body = SupabaseAuthRequestDto(email.trim(), password))
            .map { resp ->
                val token = resp.accessToken
                val userId = resp.user?.id
                if (!token.isNullOrBlank() && !userId.isNullOrBlank()) {
                    val expiresAt = resp.expiresAt
                        ?: (Instant.now().epochSecond + (resp.expiresIn ?: 3600L))
                    val session = UserSession(
                        userId = userId,
                        email = resp.user.email ?: email.trim(),
                        accessToken = token,
                        refreshToken = resp.refreshToken.orEmpty(),
                        expiresAtEpochSeconds = expiresAt,
                        isDemoMode = false,
                    )
                    tokenStore.saveSession(session)
                    SignUpResult.SignedIn(session)
                } else {
                    SignUpResult.ConfirmEmailRequired
                }
            }
    }

    fun sendPasswordReset(email: String): Completable {
        if (!isSupabaseConfigured()) {
            return Completable.error(IllegalStateException("Supabase is not configured."))
        }
        return authService.sendPasswordRecovery(SupabaseRecoverRequestDto(email.trim()))
    }

    fun startDemoMode(): Completable = Completable.defer {
        val demoSession = UserSession(
            userId = "demo-user",
            email = "demo@fridgecheck.app",
            accessToken = "",
            refreshToken = "",
            expiresAtEpochSeconds = Long.MAX_VALUE,
            isDemoMode = true,
        )
        clearLocalDatabase()
            .andThen(
                database.inventoryDao().upsertAll(
                    SeedData.demoInventory().map { InventoryEntity.fromDomain(it) },
                ),
            )
            .andThen(
                database.shoppingListDao().upsertAll(
                    SeedData.demoShoppingList().map { ShoppingListEntity.fromDomain(it) },
                ),
            )
            .andThen(
                database.scanRecordDao().upsertAll(
                    SeedData.demoScans().map { ScanRecordEntity.fromDomain(it) },
                ),
            )
            .doOnComplete { tokenStore.saveSession(demoSession) }
    }

    fun signOut(): Completable = Completable.defer {
        val session = tokenStore.currentSession()
        val remoteLogout = if (session != null && !session.isDemoMode && isSupabaseConfigured()) {
            authService.logout().onErrorComplete()
        } else {
            Completable.complete()
        }
        remoteLogout
            .doFinally { tokenStore.clearSession() }
            .andThen(clearLocalDatabase())
    }

    private fun clearLocalDatabase(): Completable = Completable.mergeArray(
        database.inventoryDao().clearAll(),
        database.shoppingListDao().clearAll(),
        database.savedRecipeDao().clearAll(),
        database.mealPlanDao().clearAll(),
        database.scanRecordDao().clearAll(),
        database.dietaryPrefsDao().clearAll(),
    )
}
