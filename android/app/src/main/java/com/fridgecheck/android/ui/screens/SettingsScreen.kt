package com.fridgecheck.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.SettingsViewModel

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel,
    onBack: () -> Unit,
) {
    val state by viewModel.uiState.collectAsState()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                }
                Text("Settings", style = MaterialTheme.typography.headlineMedium)
            }
        }

        if (state.error != null || state.message != null) {
            item {
                StatusBanner(
                    message = state.error ?: state.message,
                    isError = state.error != null,
                    onDismiss = viewModel::clearBanner,
                )
            }
        }

        // Account & Sync
        item {
            FridgeCard {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Account & Sync", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = if (state.session?.isDemoMode == true) {
                            "Interactive Demo Mode (local Room cache only)"
                        } else {
                            "Signed in as ${state.session?.email ?: "Unknown"}"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (state.session?.isDemoMode == false) {
                        Button(
                            onClick = viewModel::syncNow,
                            enabled = !state.isSyncing,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            if (state.isSyncing) {
                                CircularProgressIndicator(color = BrandColors.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("Syncing…")
                            } else {
                                Icon(Icons.Rounded.Sync, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text("Sync Inventory & Lists Now")
                            }
                        }
                    }
                }
            }
        }

        // Dietary Preferences
        item {
            FridgeCard {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("Dietary Preferences", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "Used to filter meal recommendations and customize AI recipe generation.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        MealPlannerLogic.dietaryTags.forEach { tag ->
                            FilterChip(
                                selected = tag in state.dietaryPrefs.tags,
                                onClick = { viewModel.toggleDietaryTag(tag) },
                                label = { Text(tag) },
                            )
                        }
                    }

                    Spacer(Modifier.height(4.dp))
                    Text("Max cooking time", style = MaterialTheme.typography.labelMedium)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(null to "Any", 20 to "20m", 30 to "30m", 45 to "45m", 60 to "60m").forEach { (mins, label) ->
                            FilterChip(
                                selected = state.dietaryPrefs.maxMinutes == mins,
                                onClick = { viewModel.setMaxMinutes(mins) },
                                label = { Text(label) },
                            )
                        }
                    }
                }
            }
        }

        // Environment status
        item {
            FridgeCard {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("Backend Configuration", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "API URL: ${state.apiBaseUrl}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        text = "Supabase Auth: ${if (state.supabaseConfigured) "Configured" else "Not configured (Demo Mode available)"}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        item {
            OutlinedButton(
                onClick = viewModel::signOut,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
            ) {
                Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null, tint = BrandColors.Red)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (state.session?.isDemoMode == true) "Exit Demo Mode" else "Sign Out",
                    color = BrandColors.Red,
                )
            }
        }
    }
}
