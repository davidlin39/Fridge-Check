package com.fridgecheck.android.ui.screens

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import com.fridgecheck.android.ui.components.CategoryBadge
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.QuantityStepper
import com.fridgecheck.android.ui.components.SectionHeader
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.ScanMode
import com.fridgecheck.android.ui.viewmodel.ScanViewModel
import java.io.File

@Composable
fun ScanScreen(
    viewModel: ScanViewModel,
) {
    val state by viewModel.uiState.collectAsState()
    val context = LocalContext.current
    var pendingCameraUri by remember { mutableStateOf<Uri?>(null) }

    val takePictureLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture(),
    ) { success ->
        val uri = pendingCameraUri
        if (success && uri != null) {
            viewModel.onImagesSelected(listOf(uri), source = "camera")
        }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            val uri = createTempScanUri(context)
            pendingCameraUri = uri
            takePictureLauncher.launch(uri)
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(maxItems = 4),
    ) { uris ->
        if (uris.isNotEmpty()) {
            viewModel.onImagesSelected(uris, source = "library")
        }
    }

    fun launchCamera() {
        val hasPermission = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        if (hasPermission) {
            val uri = createTempScanUri(context)
            pendingCameraUri = uri
            takePictureLauncher.launch(uri)
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column {
                Text("AI Scanner", style = MaterialTheme.typography.headlineMedium)
                Text(
                    text = "Snap your fridge or a recipe screenshot to recognize ingredients automatically.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        // Mode switcher: Fridge vs Recipe
        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surfaceVariant,
            ) {
                Row(modifier = Modifier.padding(4.dp)) {
                    listOf(
                        ScanMode.FRIDGE to "Scan Fridge",
                        ScanMode.RECIPE to "Scan Recipe",
                    ).forEach { (mode, label) ->
                        val selected = state.mode == mode
                        Surface(
                            onClick = { viewModel.setMode(mode) },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(10.dp),
                            color = if (selected) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.surfaceVariant,
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 10.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = label,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }

        if (state.error != null || state.message != null) {
            item {
                StatusBanner(
                    message = state.error ?: state.message,
                    isError = state.error != null,
                    onDismiss = viewModel::clearBanner,
                    onRetry = if (state.error != null && state.selectedUris.isNotEmpty()) viewModel::runScan else null,
                )
            }
        }

        // Capture / Upload action card
        item {
            FridgeCard {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        text = if (state.mode == ScanMode.FRIDGE) {
                            "Fridge & Pantry Photo"
                        } else {
                            "Recipe Screenshot or Cookbook Page"
                        },
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        text = "Images are compressed on-device and analyzed by the Fridge Check AI backend. Photos are never stored.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    if (state.selectedUris.isNotEmpty()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            state.selectedUris.forEach { uri ->
                                AsyncImage(
                                    model = uri,
                                    contentDescription = "Selected scan photo",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .size(72.dp)
                                        .clip(RoundedCornerShape(12.dp)),
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Button(
                            onClick = ::launchCamera,
                            enabled = !state.isScanning && !state.isSaving,
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                            modifier = Modifier.weight(1f),
                        ) {
                            Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Camera")
                        }
                        FilledTonalButton(
                            onClick = {
                                photoPickerLauncher.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                                )
                            },
                            enabled = !state.isScanning && !state.isSaving,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Gallery")
                        }
                    }

                    if (state.isScanning) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                            Text(
                                text = "Analyzing photo with AI vision…",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }
        }

        // Fridge Detections Review
        if (state.detections.isNotEmpty()) {
            item {
                SectionHeader(title = "Review Detected Items (${state.detections.size})")
            }
            itemsIndexed(state.detections) { index, det ->
                FridgeCard {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CategoryBadge(category = det.category)
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(det.name, style = MaterialTheme.typography.titleMedium)
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = "${(det.confidence * 100).toInt()}% match",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                if (det.requiresConfirmation) {
                                    Icon(
                                        Icons.Rounded.Warning,
                                        contentDescription = "Check quantity",
                                        tint = BrandColors.Amber,
                                        modifier = Modifier.size(14.dp),
                                    )
                                    Text(
                                        text = "Check qty",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BrandColors.Amber,
                                    )
                                }
                            }
                        }
                        QuantityStepper(
                            quantity = det.quantity ?: 1.0,
                            onDecrement = { viewModel.updateDetectionQuantity(index, -1.0) },
                            onIncrement = { viewModel.updateDetectionQuantity(index, 1.0) },
                        )
                        IconButton(onClick = { viewModel.removeDetection(index) }) {
                            Icon(Icons.Rounded.Close, contentDescription = "Remove detection")
                        }
                    }
                }
            }
            item {
                Button(
                    onClick = viewModel::confirmDetectionsToInventory,
                    enabled = !state.isSaving,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp),
                ) {
                    if (state.isSaving) {
                        CircularProgressIndicator(color = BrandColors.White, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                    } else {
                        Icon(Icons.Rounded.CheckCircle, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Add ${state.detections.size} Items to Fridge")
                    }
                }
            }
        }

        // Scanned Recipe Review
        state.scannedRecipe?.let { scanned ->
            item {
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(scanned.meal.name, style = MaterialTheme.typography.titleLarge)
                        Text(
                            text = "${scanned.meal.servings} servings · ${scanned.meal.ingredients.size} ingredients",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (scanned.inferredFields.isNotEmpty()) {
                            Text(
                                text = "Inferred: ${scanned.inferredFields.joinToString(", ")}",
                                style = MaterialTheme.typography.labelSmall,
                                color = BrandColors.Amber,
                            )
                        }
                        scanned.meal.ingredients.forEach { ing ->
                            Text("• ${ing.quantity} × ${ing.name}", style = MaterialTheme.typography.bodyMedium)
                        }
                        Spacer(Modifier.height(4.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = { viewModel.saveScannedRecipeAndAddMissing(addMissingToList = true) },
                                enabled = !state.isSaving,
                                colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Save & Add Missing")
                            }
                            OutlinedButton(
                                onClick = { viewModel.saveScannedRecipeAndAddMissing(addMissingToList = false) },
                                enabled = !state.isSaving,
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Save Only")
                            }
                        }
                    }
                }
            }
        }

        // Recent Scan History
        if (state.scanHistory.isNotEmpty()) {
            item {
                SectionHeader(title = "Recent Scans")
            }
            itemsIndexed(state.scanHistory.take(5)) { _, scan ->
                FridgeCard {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = "${scan.detections.size} items recognized",
                                style = MaterialTheme.typography.titleSmall,
                            )
                            Text(
                                text = scan.createdAt.take(10),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = scan.detections.joinToString(", ") { it.name },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

private fun createTempScanUri(context: Context): Uri {
    val dir = File(context.cacheDir, "scans").apply { mkdirs() }
    val file = File(dir, "scan_${System.currentTimeMillis()}.jpg")
    return FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
}
