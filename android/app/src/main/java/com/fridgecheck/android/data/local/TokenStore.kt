package com.fridgecheck.android.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.fridgecheck.android.domain.model.UserSession
import dagger.hilt.android.qualifiers.ApplicationContext
import io.reactivex.rxjava3.core.Observable
import io.reactivex.rxjava3.subjects.BehaviorSubject
import java.util.Optional
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Securely persists authentication tokens and session metadata using EncryptedSharedPreferences.
 * Exposes an RxJava BehaviorSubject so auth state changes reactively update the UI.
 */
interface TokenStore {
    val sessionStream: Observable<Optional<UserSession>>
    fun currentSession(): UserSession?
    fun saveSession(session: UserSession)
    fun clearSession()
}

@Singleton
class EncryptedTokenStore @Inject constructor(
    @ApplicationContext context: Context,
) : TokenStore {

    private val prefs: SharedPreferences? = createEncryptedPrefs(context)
    private val subject: BehaviorSubject<Optional<UserSession>> =
        BehaviorSubject.createDefault(Optional.ofNullable(readSessionFromPrefs()))

    override val sessionStream: Observable<Optional<UserSession>> = subject.hide()

    override fun currentSession(): UserSession? = subject.value?.orElse(null)

    override fun saveSession(session: UserSession) {
        prefs?.edit()
            ?.putString(KEY_USER_ID, session.userId)
            ?.putString(KEY_EMAIL, session.email)
            ?.putString(KEY_ACCESS_TOKEN, session.accessToken)
            ?.putString(KEY_REFRESH_TOKEN, session.refreshToken)
            ?.putLong(KEY_EXPIRES_AT, session.expiresAtEpochSeconds)
            ?.putBoolean(KEY_DEMO_MODE, session.isDemoMode)
            ?.apply()
        subject.onNext(Optional.of(session))
    }

    override fun clearSession() {
        prefs?.edit()?.clear()?.apply()
        subject.onNext(Optional.empty())
    }

    private fun readSessionFromPrefs(): UserSession? {
        val store = prefs ?: return null
        val userId = store.getString(KEY_USER_ID, null) ?: return null
        val email = store.getString(KEY_EMAIL, null).orEmpty()
        val accessToken = store.getString(KEY_ACCESS_TOKEN, null).orEmpty()
        val refreshToken = store.getString(KEY_REFRESH_TOKEN, null).orEmpty()
        val expiresAt = store.getLong(KEY_EXPIRES_AT, 0L)
        val isDemo = store.getBoolean(KEY_DEMO_MODE, false)
        if (!isDemo && accessToken.isBlank()) return null
        return UserSession(
            userId = userId,
            email = email,
            accessToken = accessToken,
            refreshToken = refreshToken,
            expiresAtEpochSeconds = expiresAt,
            isDemoMode = isDemo,
        )
    }

    companion object {
        private const val PREFS_FILE = "fridge_check_secure_session"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_EMAIL = "email"
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_EXPIRES_AT = "expires_at"
        private const val KEY_DEMO_MODE = "demo_mode"

        private fun createEncryptedPrefs(context: Context): SharedPreferences? {
            fun open(): SharedPreferences {
                val masterKey = MasterKey.Builder(context)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build()
                return EncryptedSharedPreferences.create(
                    context,
                    PREFS_FILE,
                    masterKey,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
                )
            }
            return runCatching { open() }
                .recoverCatching {
                    // Recover from a corrupted keystore entry by recreating encrypted storage once.
                    context.deleteSharedPreferences(PREFS_FILE)
                    open()
                }
                .getOrNull() // Never fall back to plaintext SharedPreferences on disk.
        }
    }
}
