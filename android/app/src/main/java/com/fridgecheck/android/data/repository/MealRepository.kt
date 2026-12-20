package com.fridgecheck.android.data.repository

import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.DietaryPrefsDao
import com.fridgecheck.android.data.local.dao.InventoryDao
import com.fridgecheck.android.data.local.dao.MealPlanDao
import com.fridgecheck.android.data.local.dao.SavedRecipeDao
import com.fridgecheck.android.data.local.entity.DietaryPrefsEntity
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.MealPlanEntity
import com.fridgecheck.android.data.local.entity.SavedRecipeEntity
import com.fridgecheck.android.data.remote.FridgeCheckApiService
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.remote.dto.CookDeductionRpcDto
import com.fridgecheck.android.data.remote.dto.CookMealRpcDto
import com.fridgecheck.android.data.remote.dto.MealGenerateRequestDto
import com.fridgecheck.android.data.repository.RowMappers.toDomain
import com.fridgecheck.android.data.repository.RowMappers.toRow
import com.fridgecheck.android.data.repository.RowMappers.toSavedRow
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.logic.RecognitionMapper
import com.fridgecheck.android.domain.model.DietaryPrefs
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealPlan
import com.fridgecheck.android.domain.model.MealPlanEntry
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Single
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.max

@Singleton
class MealRepository @Inject constructor(
    private val savedRecipeDao: SavedRecipeDao,
    private val mealPlanDao: MealPlanDao,
    private val dietaryPrefsDao: DietaryPrefsDao,
    private val inventoryDao: InventoryDao,
    private val apiService: FridgeCheckApiService,
    private val restService: SupabaseRestService,
    private val tokenStore: TokenStore,
) {
    fun observeSavedRecipes(): Flowable<List<Meal>> =
        savedRecipeDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    fun observeMealPlans(): Flowable<List<MealPlan>> =
        mealPlanDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    fun observeDietaryPrefs(): Flowable<DietaryPrefs> =
        dietaryPrefsDao.observe().map { rows ->
            rows.firstOrNull()?.toDomain() ?: DietaryPrefs()
        }

    fun generateAiRecipe(
        request: String,
        servings: Int = 4,
        dietary: List<String> = emptyList(),
        exclude: List<String> = emptyList(),
        maxMinutes: Int? = null,
    ): Single<Meal> {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) {
            return Single.error(
                IllegalStateException(
                    "Sign in with your Fridge Check account to generate custom AI recipes via the backend.",
                ),
            )
        }
        return apiService.generateMeal(
            MealGenerateRequestDto(
                request = request.trim(),
                servings = servings.coerceIn(1, 20),
                dietary = dietary,
                exclude = exclude,
                maxMinutes = maxMinutes,
            ),
        ).map { dto -> RecognitionMapper.mapGeneratedRecipe(dto) }
    }

    fun saveRecipe(meal: Meal): Completable {
        val normalized = meal.copy(
            id = if (meal.id.startsWith("meal-")) UUID.randomUUID().toString() else meal.id,
        )
        val session = tokenStore.currentSession()
        return savedRecipeDao.upsert(SavedRecipeEntity.fromDomain(normalized))
            .andThen(
                if (session != null && !session.isDemoMode) {
                    restService.upsertSavedRecipes(rows = listOf(normalized.toSavedRow(session.userId)))
                        .onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    fun deleteRecipe(id: String): Completable {
        val session = tokenStore.currentSession()
        return savedRecipeDao.deleteById(id)
            .andThen(
                if (session != null && !session.isDemoMode) {
                    restService.deleteSavedRecipeById("eq.$id").onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    fun saveMealPlan(plan: MealPlan): Completable {
        val session = tokenStore.currentSession()
        return mealPlanDao.upsert(MealPlanEntity.fromDomain(plan))
            .andThen(
                if (session != null && !session.isDemoMode) {
                    restService.upsertMealPlans(rows = listOf(plan.toRow(session.userId)))
                        .onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    /**
     * Marks a planned meal as cooked: deducts matched ingredients from Room inventory,
     * marks the plan entry cooked, and calls Supabase's transactional `cook_meal` RPC.
     */
    fun markEntryCooked(plan: MealPlan, entry: MealPlanEntry): Single<Int> =
        inventoryDao.getAllOnce().flatMap { invEntities ->
            val inventory = invEntities.map { it.toDomain() }
            val cookPlan = MealPlannerLogic.planDeductions(entry, inventory)
            val nowIso = Instant.now().toString()
            val batchId = UUID.randomUUID().toString()

            val deductionMap = cookPlan.deductions
                .groupBy { it.itemId }
                .mapValues { (_, list) -> list.sumOf { it.amount } }
            val updatedInventory = inventory.map { item ->
                val amount = deductionMap[item.id]
                if (amount != null) item.copy(quantity = max(0.0, item.quantity - amount)) else item
            }

            val updatedPlan = plan.copy(
                entries = plan.entries.map {
                    if (it.id == entry.id) it.copy(cookedAt = nowIso) else it
                },
                updatedAt = nowIso,
            )

            val localUpdate = inventoryDao.upsertAll(updatedInventory.map { InventoryEntity.fromDomain(it) })
                .andThen(mealPlanDao.upsert(MealPlanEntity.fromDomain(updatedPlan)))

            val session = tokenStore.currentSession()
            val remoteRpc = if (session != null && !session.isDemoMode) {
                restService.cookMeal(
                    CookMealRpcDto(
                        batchId = batchId,
                        entryId = entry.id,
                        mealName = entry.meal.name,
                        servings = entry.servings,
                        ingredients = MealPlannerLogic.scaleMeal(entry.meal, entry.servings).ingredients,
                        deductions = cookPlan.deductions.map {
                            CookDeductionRpcDto(itemId = it.itemId, amount = it.amount)
                        },
                    ),
                ).andThen(
                    restService.upsertMealPlans(rows = listOf(updatedPlan.toRow(session.userId))),
                ).onErrorComplete()
            } else {
                Completable.complete()
            }

            localUpdate.andThen(remoteRpc).toSingleDefault(cookPlan.deductions.size)
        }

    fun saveDietaryPrefs(prefs: DietaryPrefs): Completable {
        val session = tokenStore.currentSession()
        return dietaryPrefsDao.upsert(DietaryPrefsEntity.fromDomain(prefs))
            .andThen(
                if (session != null && !session.isDemoMode) {
                    restService.upsertDietaryPreferences(row = prefs.toRow(session.userId))
                        .onErrorComplete()
                } else {
                    Completable.complete()
                },
            )
    }

    fun syncFromRemote(): Completable {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) return Completable.complete()
        val expectedUserId = session.userId

        val recipesSync = restService.fetchSavedRecipes()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                savedRecipeDao.clearAll().andThen(
                    savedRecipeDao.upsertAll(rows.map { SavedRecipeEntity.fromDomain(it.toDomain()) }),
                )
            }
        val plansSync = restService.fetchMealPlans()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                mealPlanDao.clearAll().andThen(
                    mealPlanDao.upsertAll(rows.map { MealPlanEntity.fromDomain(it.toDomain()) }),
                )
            }
        val dietarySync = restService.fetchDietaryPreferences()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                val prefs = rows.firstOrNull()?.toDomain() ?: DietaryPrefs()
                dietaryPrefsDao.upsert(DietaryPrefsEntity.fromDomain(prefs))
            }

        return Completable.mergeDelayError(listOf(recipesSync, plansSync, dietarySync))
    }
}
