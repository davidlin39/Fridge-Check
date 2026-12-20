package com.fridgecheck.android

import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.remote.ApiErrorParser
import com.fridgecheck.android.data.remote.BackendAuthInterceptor
import com.fridgecheck.android.data.remote.FridgeCheckApiService
import com.fridgecheck.android.data.remote.dto.MealGenerateRequestDto
import com.fridgecheck.android.domain.model.UserSession
import com.google.gson.GsonBuilder
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.mockito.kotlin.mock
import org.mockito.kotlin.whenever
import retrofit2.Retrofit
import retrofit2.adapter.rxjava3.RxJava3CallAdapterFactory
import retrofit2.converter.gson.GsonConverterFactory

class FridgeCheckApiIntegrationTest {

    private lateinit var server: MockWebServer
    private lateinit var tokenStore: TokenStore
    private lateinit var api: FridgeCheckApiService

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()

        tokenStore = mock()
        whenever(tokenStore.currentSession()).thenReturn(
            UserSession(
                userId = "user-123",
                email = "test@example.com",
                accessToken = "jwt-test-token",
                refreshToken = "refresh-token",
                expiresAtEpochSeconds = 9999999999L,
                isDemoMode = false,
            ),
        )

        val client = OkHttpClient.Builder()
            .addInterceptor(BackendAuthInterceptor(tokenStore))
            .build()

        api = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(GsonBuilder().create()))
            .addCallAdapterFactory(RxJava3CallAdapterFactory.createSynchronous())
            .build()
            .create(FridgeCheckApiService::class.java)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun scanFridge_sendsBearerAuthAndMultipartImages() {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"detections":[{"name":"Whole Milk","category":"dairy","quantity":1,"confidence":0.95,"location":"fridge","requires_confirmation":false}]}"""),
        )

        val part = MultipartBody.Part.createFormData(
            "images",
            "fridge.jpg",
            byteArrayOf(1, 2, 3).toRequestBody("image/jpeg".toMediaType()),
        )

        val observer = api.scanFridge(listOf(part)).test()
        observer.assertComplete()
        observer.assertNoErrors()
        val body = observer.values().first()
        assertEquals(1, body.detections?.size)
        assertEquals("Whole Milk", body.detections?.first()?.name)

        val recorded = server.takeRequest()
        assertEquals("/api/scan/fridge", recorded.path)
        assertEquals("Bearer jwt-test-token", recorded.getHeader("Authorization"))
        assertTrue(recorded.getHeader("Content-Type").orEmpty().startsWith("multipart/form-data"))
    }

    @Test
    fun generateMeal_postsJsonAndParsesStructuredRecipe() {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody(
                    """{
                        "name":"Quick Chicken Bowl",
                        "description":"High protein bowl",
                        "servings":2,
                        "prep_minutes":10,
                        "cook_minutes":15,
                        "ingredients":[{"name":"Chicken Breast","quantity":1,"category":"meat","optional":false}],
                        "instructions":["Cook chicken","Serve over rice"]
                    }""",
                ),
        )

        val observer = api.generateMeal(
            MealGenerateRequestDto(request = "quick chicken bowl", servings = 2, dietary = listOf("high-protein")),
        ).test()

        observer.assertComplete()
        assertEquals("Quick Chicken Bowl", observer.values().first().name)
        val recorded = server.takeRequest()
        assertEquals("/api/meals/generate", recorded.path)
        assertEquals("Bearer jwt-test-token", recorded.getHeader("Authorization"))
    }

    @Test
    fun errorResponse_extractsFastApiDetailMessage() {
        server.enqueue(
            MockResponse()
                .setResponseCode(429)
                .setBody("""{"detail":"Daily scan limit reached. Please try again tomorrow."}"""),
        )

        val observer = api.generateMeal(MealGenerateRequestDto(request = "pasta")).test()
        observer.assertError { err ->
            ApiErrorParser.parse(err) == "Daily scan limit reached. Please try again tomorrow."
        }
    }
}
