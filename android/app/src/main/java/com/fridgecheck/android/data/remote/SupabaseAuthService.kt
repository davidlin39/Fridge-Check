package com.fridgecheck.android.data.remote

import com.fridgecheck.android.data.remote.dto.SupabaseAuthRequestDto
import com.fridgecheck.android.data.remote.dto.SupabaseAuthResponseDto
import com.fridgecheck.android.data.remote.dto.SupabaseRecoverRequestDto
import com.fridgecheck.android.data.remote.dto.SupabaseRefreshRequestDto
import com.fridgecheck.android.data.remote.dto.SupabaseUserDto
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Single
import retrofit2.Call
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

/**
 * Retrofit contract for Supabase GoTrue Auth REST endpoints.
 */
interface SupabaseAuthService {
    @POST("auth/v1/signup")
    fun signUp(
        @Body body: SupabaseAuthRequestDto,
    ): Single<SupabaseAuthResponseDto>

    @POST("auth/v1/token")
    fun signInWithPassword(
        @Query("grant_type") grantType: String = "password",
        @Body body: SupabaseAuthRequestDto,
    ): Single<SupabaseAuthResponseDto>

    @POST("auth/v1/token")
    fun refreshToken(
        @Query("grant_type") grantType: String = "refresh_token",
        @Body body: SupabaseRefreshRequestDto,
    ): Single<SupabaseAuthResponseDto>

    @POST("auth/v1/token")
    fun refreshTokenSync(
        @Query("grant_type") grantType: String = "refresh_token",
        @Body body: SupabaseRefreshRequestDto,
    ): Call<SupabaseAuthResponseDto>

    @POST("auth/v1/recover")
    fun sendPasswordRecovery(
        @Body body: SupabaseRecoverRequestDto,
    ): Completable

    @POST("auth/v1/logout")
    fun logout(): Completable

    @GET("auth/v1/user")
    fun currentUser(): Single<SupabaseUserDto>
}
