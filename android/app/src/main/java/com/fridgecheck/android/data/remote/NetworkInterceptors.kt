package com.fridgecheck.android.data.remote

import com.fridgecheck.android.BuildConfig
import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.remote.dto.SupabaseRefreshRequestDto
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import java.io.IOException
import java.time.Instant
import javax.inject.Provider

/**
 * Attaches the user's Supabase Bearer access token to FastAPI backend requests.
 * Refuses to transmit live tokens over cleartext HTTP except to loopback hosts in debug builds.
 */
class BackendAuthInterceptor(
    private val tokenStore: TokenStore,
    private val allowCleartextLoopback: Boolean = BuildConfig.DEBUG,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val session = tokenStore.currentSession()
        val req = original.newBuilder().apply {
            if (session != null && !session.isDemoMode && session.accessToken.isNotBlank()) {
                val url = original.url
                if (!url.isHttps && !(allowCleartextLoopback && isLoopbackHost(url.host))) {
                    throw IOException(
                        "Refusing to send authentication token over unencrypted HTTP (${url.host}). Configure an HTTPS backend URL.",
                    )
                }
                header("Authorization", "Bearer ${session.accessToken}")
            }
        }.build()
        return chain.proceed(req)
    }

    private fun isLoopbackHost(host: String): Boolean =
        host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2" || host == "::1"
}

/**
 * Attaches Supabase `apikey` and `Authorization: Bearer <token>` headers for GoTrue & PostgREST.
 */
class SupabaseHeaderInterceptor(
    private val publishableKey: String,
    private val tokenStore: TokenStore,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val session = tokenStore.currentSession()
        val token = session?.takeIf { !it.isDemoMode && it.accessToken.isNotBlank() }?.accessToken
            ?: publishableKey
        val req = chain.request().newBuilder()
            .header("apikey", publishableKey)
            .header("Authorization", "Bearer $token")
            .build()
        return chain.proceed(req)
    }
}

/**
 * Transparently refreshes expired Supabase JWTs on HTTP 401 and retries the original request once.
 */
class SupabaseTokenAuthenticator(
    private val tokenStore: TokenStore,
    private val authServiceProvider: Provider<SupabaseAuthService>,
) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) >= 2) return null
        val current = tokenStore.currentSession() ?: return null
        if (current.isDemoMode || current.refreshToken.isBlank()) return null

        synchronized(this) {
            val latest = tokenStore.currentSession() ?: return null
            if (latest.accessToken != current.accessToken && latest.accessToken.isNotBlank()) {
                return response.request.newBuilder()
                    .header("Authorization", "Bearer ${latest.accessToken}")
                    .build()
            }

            val refreshed = runCatching {
                authServiceProvider.get()
                    .refreshTokenSync(body = SupabaseRefreshRequestDto(latest.refreshToken))
                    .execute()
            }.getOrNull()

            val body = refreshed?.body()
            if (refreshed?.isSuccessful == true && !body?.accessToken.isNullOrBlank()) {
                val expiresAt = body?.expiresAt
                    ?: (Instant.now().epochSecond + (body?.expiresIn ?: 3600L))
                val updated = latest.copy(
                    accessToken = body!!.accessToken!!,
                    refreshToken = body.refreshToken ?: latest.refreshToken,
                    expiresAtEpochSeconds = expiresAt,
                )
                tokenStore.saveSession(updated)
                return response.request.newBuilder()
                    .header("Authorization", "Bearer ${updated.accessToken}")
                    .build()
            }
            return null
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }
}
