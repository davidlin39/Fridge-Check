package com.fridgecheck.android

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.fridgecheck.android.data.local.FridgeCheckDatabase
import com.fridgecheck.android.data.local.entity.InventoryEntity
import com.fridgecheck.android.data.local.entity.MealPlanEntity
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.model.MealPlanEntry
import com.fridgecheck.android.domain.model.MealSlot
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RoomDatabaseIntegrationTest {

    private lateinit var db: FridgeCheckDatabase

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db = Room.inMemoryDatabaseBuilder(context, FridgeCheckDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun inventoryDao_persistsAndEmitsViaRxJavaFlowable() {
        val entity = InventoryEntity(
            id = "inv-room-1",
            name = "Greek Yogurt",
            category = "dairy",
            quantity = 2.0,
            lowAt = 1.0,
            location = "fridge",
            staple = true,
            expiresAt = "2026-12-25T00:00:00Z",
            addedAt = "2026-12-20T00:00:00Z",
        )

        db.inventoryDao().upsert(entity).test().assertComplete()

        val list = db.inventoryDao().getAllOnce().blockingGet()
        assertEquals(1, list.size)
        assertEquals("Greek Yogurt", list.first().name)

        db.inventoryDao().deleteById("inv-room-1").test().assertComplete()
        assertEquals(0, db.inventoryDao().getAllOnce().blockingGet().size)
    }

    @Test
    fun mealPlanDao_roundTripsComplexJsonEntriesViaTypeConverters() {
        val meal = MealPlannerLogic.mealCatalog.first()
        val entry = MealPlanEntry(
            id = "entry-1",
            day = 2,
            slot = MealSlot.DINNER,
            time = "19:00",
            meal = meal,
            servings = 4,
        )
        val planEntity = MealPlanEntity(
            id = "plan-1",
            weekStart = "2026-12-14",
            entries = listOf(entry),
            createdAt = "2026-12-20T00:00:00Z",
            updatedAt = "2026-12-20T00:00:00Z",
        )

        db.mealPlanDao().upsert(planEntity).test().assertComplete()
        val loaded = db.mealPlanDao().getAllOnce().blockingGet()
        assertEquals(1, loaded.size)
        assertEquals(meal.name, loaded.first().entries.first().meal.name)
    }
}
