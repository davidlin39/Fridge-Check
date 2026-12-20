package com.fridgecheck.android.di

import android.content.Context
import androidx.room.Room
import com.fridgecheck.android.BuildConfig
import com.fridgecheck.android.data.local.EncryptedTokenStore
import com.fridgecheck.android.data.local.FridgeCheckDatabase
import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.DietaryPrefsDao
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.dao.MealPlanDao
import com.fridgecheck.android.data.local.dao.SavedRecipeDao
import com.fridgecheck.android.data.local.dao.ScanRecordDao
import com.fridgecheck.android.data.local.dao.ShoppingListDao
import com.fridgecheck.android.data.remote.BackendAuthInterceptor
import com.fridgecheck.android.data.remote.FridgeCheckApiService
import com.fridgecheck.android.data.remote.SupabaseAuthService
import com.fridgecheck.android.data.remote.SupabaseHeaderInterceptor
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.remote.SupabaseTokenAuthenticator
import com.fridgecheck.android.util.AppSchedulerProvider
import com.fridgecheck.android.util.SchedulerProvider
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.adapter.rxjava3.RxJava3CallAdapterFactory
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Named
import javax.inject.Provider
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class BindingsModule {
    @Binds
    @Singleton
    abstract fun bindSchedulerProvider(impl: AppSchedulerProvider): SchedulerProvider

    @Binds
    @Singleton
    abstract fun bindTokenStore(impl: EncryptedTokenStore): TokenStore
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {
    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): FridgeCheckDatabase =
        Room.databaseBuilder(
            context,
            FridgeCheckDatabase::class.java,
            "fridge_check.db",
        ).fallbackToDestructiveMigration().build()

    @Provides
    fun provideInventoryDao(db: FridgeCheckDatabase): InventoryDao = db.inventoryDao()

    @Provides
    fun provideShoppingListDao(db: FridgeCheckDatabase): ShoppingListDao = db.shoppingListDao()

    @Provides
    fun provideSavedRecipeDao(db: FridgeCheckDatabase): SavedRecipeDao = db.savedRecipeDao()

    @Provides
    fun provideMealPlanDao(db: FridgeCheckDatabase): MealPlanDao = db.mealPlanDao()

    @Provides
    fun provideScanRecordDao(db: FridgeCheckDatabase): ScanRecordDao = db.scanRecordDao()

    @Provides
    fun provideDietaryPrefsDao(db: FridgeCheckDatabase): DietaryPrefsDao = db.dietaryPrefsDao()
}

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    private fun ensureTrailingSlash(url: String, fallback: String): String {
        val clean = url.trim().ifBlank { fallback }
        return if (clean.endsWith("/")) clean else "$clean/"
    }

    @Provides
    @Singleton
    fun provideGson(): Gson = GsonBuilder().serializeNulls().create()

    @Provides
    @Singleton
    fun provideLoggingInterceptor(): HttpLoggingInterceptor =
        HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) {
                HttpLoggingInterceptor.Level.BASIC
            } else {
                HttpLoggingInterceptor.Level.NONE
            }
            redactHeader("Authorization")
            redactHeader("apikey")
        }

    @Provides
    @Singleton
    @Named("backend")
    fun provideBackendOkHttp(
        tokenStore: TokenStore,
        authServiceProvider: Provider<SupabaseAuthService>,
        logging: HttpLoggingInterceptor,
    ): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .addInterceptor(BackendAuthInterceptor(tokenStore))
        .authenticator(SupabaseTokenAuthenticator(tokenStore, authServiceProvider))
        .addInterceptor(logging)
        .build()

    @Provides
    @Singleton
    @Named("supabase")
    fun provideSupabaseOkHttp(
        tokenStore: TokenStore,
        authServiceProvider: Provider<SupabaseAuthService>,
        logging: HttpLoggingInterceptor,
    ): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .addInterceptor(SupabaseHeaderInterceptor(BuildConfig.SUPABASE_PUBLISHABLE_KEY, tokenStore))
        .authenticator(SupabaseTokenAuthenticator(tokenStore, authServiceProvider))
        .addInterceptor(logging)
        .build()

    @Provides
    @Singleton
    @Named("backend")
    fun provideBackendRetrofit(
        @Named("backend") okHttpClient: OkHttpClient,
        gson: Gson,
    ): Retrofit = Retrofit.Builder()
        .baseUrl(ensureTrailingSlash(BuildConfig.API_BASE_URL, "http://10.0.2.2:8000/"))
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create(gson))
        .addCallAdapterFactory(RxJava3CallAdapterFactory.create())
        .build()

    @Provides
    @Singleton
    @Named("supabase")
    fun provideSupabaseRetrofit(
        @Named("supabase") okHttpClient: OkHttpClient,
        gson: Gson,
    ): Retrofit = Retrofit.Builder()
        .baseUrl(ensureTrailingSlash(BuildConfig.SUPABASE_URL, "https://placeholder.supabase.co/"))
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create(gson))
        .addCallAdapterFactory(RxJava3CallAdapterFactory.create())
        .build()

    @Provides
    @Singleton
    fun provideFridgeCheckApiService(
        @Named("backend") retrofit: Retrofit,
    ): FridgeCheckApiService = retrofit.create(FridgeCheckApiService::class.java)

    @Provides
    @Singleton
    fun provideSupabaseAuthService(
        @Named("supabase") retrofit: Retrofit,
    ): SupabaseAuthService = retrofit.create(SupabaseAuthService::class.java)

    @Provides
    @Singleton
    fun provideSupabaseRestService(
        @Named("supabase") retrofit: Retrofit,
    ): SupabaseRestService = retrofit.create(SupabaseRestService::class.java)
}
