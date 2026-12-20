package com.fridgecheck.android.data.remote

import com.fridgecheck.android.data.remote.dto.FridgeScanResponseDto
import com.fridgecheck.android.data.remote.dto.GeneratedRecipeDto
import com.fridgecheck.android.data.remote.dto.HealthResponseDto
import com.fridgecheck.android.data.remote.dto.MealGenerateRequestDto
import com.fridgecheck.android.data.remote.dto.RecipeScanResponseDto
import io.reactivex.rxjava3.core.Single
import okhttp3.MultipartBody
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.Part

/**
 * Retrofit contract for the existing FastAPI backend (backend/app/main.py).
 */
interface FridgeCheckApiService {
    @GET("health")
    fun health(): Single<HealthResponseDto>

    @Multipart
    @POST("api/scan/fridge")
    fun scanFridge(
        @Part images: List<MultipartBody.Part>,
    ): Single<FridgeScanResponseDto>

    @Multipart
    @POST("api/scan/recipe")
    fun scanRecipe(
        @Part images: List<MultipartBody.Part>,
    ): Single<RecipeScanResponseDto>

    @POST("api/meals/generate")
    fun generateMeal(
        @Body request: MealGenerateRequestDto,
    ): Single<GeneratedRecipeDto>
}
