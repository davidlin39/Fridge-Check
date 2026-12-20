package com.fridgecheck.android.data.repository

import android.net.Uri
import com.fridgecheck.android.data.local.TokenStore
import com.fridgecheck.android.data.local.dao.ScanRecordDao
import com.fridgecheck.android.data.local.entity.ScanRecordEntity
import com.fridgecheck.android.data.remote.FridgeCheckApiService
import com.fridgecheck.android.data.remote.SupabaseRestService
import com.fridgecheck.android.data.repository.RowMappers.toDomain
import com.fridgecheck.android.data.repository.RowMappers.toRow
import com.fridgecheck.android.domain.logic.RecognitionMapper
import com.fridgecheck.android.domain.model.DetectedItem
import com.fridgecheck.android.domain.model.ScanRecord
import com.fridgecheck.android.domain.model.ScannedRecipe
import com.fridgecheck.android.util.ImageCompressor
import io.reactivex.rxjava3.core.Completable
import io.reactivex.rxjava3.core.Flowable
import io.reactivex.rxjava3.core.Single
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ScanRepository @Inject constructor(
    private val scanRecordDao: ScanRecordDao,
    private val apiService: FridgeCheckApiService,
    private val restService: SupabaseRestService,
    private val tokenStore: TokenStore,
    private val imageCompressor: ImageCompressor,
) {
    fun observeScans(): Flowable<List<ScanRecord>> =
        scanRecordDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    fun scanFridgePhotos(imageUris: List<Uri>): Single<List<DetectedItem>> {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) {
            return Single.error(
                IllegalStateException(
                    "Sign in with your Fridge Check account to run live AI vision scans against the backend.",
                ),
            )
        }
        return Single.fromCallable {
            imageUris.mapIndexed { index, uri ->
                imageCompressor.prepareMultipartImage(uri, partName = "images", fileName = "fridge_$index.jpg")
            }
        }.flatMap { parts ->
            apiService.scanFridge(parts)
        }.map { resp ->
            RecognitionMapper.mapDetections(resp.detections.orEmpty())
        }
    }

    fun scanRecipePhotos(imageUris: List<Uri>): Single<ScannedRecipe> {
        val session = tokenStore.currentSession()
        if (session == null || session.isDemoMode) {
            return Single.error(
                IllegalStateException(
                    "Sign in with your Fridge Check account to extract recipes from photos via the backend.",
                ),
            )
        }
        return Single.fromCallable {
            imageUris.mapIndexed { index, uri ->
                imageCompressor.prepareMultipartImage(uri, partName = "images", fileName = "recipe_$index.jpg")
            }
        }.flatMap { parts ->
            apiService.scanRecipe(parts)
        }.map { resp ->
            RecognitionMapper.mapScannedRecipe(resp)
        }
    }

    fun recordScan(source: String, detections: List<DetectedItem>): Completable {
        val record = ScanRecord(
            id = UUID.randomUUID().toString(),
            createdAt = Instant.now().toString(),
            source = source,
            detections = detections,
        )
        val session = tokenStore.currentSession()
        return scanRecordDao.upsert(ScanRecordEntity.fromDomain(record))
            .andThen(
                if (session != null && !session.isDemoMode) {
                    restService.upsertScanHistory(rows = listOf(record.toRow(session.userId)))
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
        return restService.fetchScanHistory()
            .flatMapCompletable { rows ->
                if (tokenStore.currentSession()?.userId != expectedUserId) {
                    return@flatMapCompletable Completable.complete()
                }
                scanRecordDao.clearAll().andThen(
                    scanRecordDao.upsertAll(rows.map { ScanRecordEntity.fromDomain(it.toDomain()) }),
                )
            }
    }
}
