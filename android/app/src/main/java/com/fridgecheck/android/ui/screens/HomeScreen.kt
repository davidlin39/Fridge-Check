package com.fridgecheck.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.RestaurantMenu
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fridgecheck.android.domain.logic.IngredientNormalizer
import com.fridgecheck.android.ui.components.CategoryBadge
import com.fridgecheck.android.ui.components.EmptyStateCard
import com.fridgecheck.android.ui.components.ExpiryBadge
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.SectionHeader
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.HomeViewModel

@Composable
fun HomeScreen(
    viewModel: HomeViewModel,
    onNavigateToFridge: () -> Unit,
    onNavigateToScan: () -> Unit,
    onNavigateToMeals: () -> Unit,
    onNavigateToList: () -> Unit,
    onNavigateToSettings: () -> Unit,
) {
    val state by viewModel.uiState.collectAsState()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text(
                        text = "Fridge Check",
                        style = MaterialTheme.typography.headlineMedium,
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    Text(
                        text = "Smart inventory, meals & grocery lists",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = viewModel::syncNow, enabled = !state.isSyncing) {
                        if (state.isSyncing) {
                            CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                        } else {
                            Icon(Icons.Rounded.Sync, contentDescription = "Sync with cloud")
                        }
                    }
                    IconButton(onClick = onNavigateToSettings) {
                        Icon(Icons.Rounded.Settings, contentDescription = "Settings")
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
                    onRetry = if (state.error != null) viewModel::syncNow else null,
                )
            }
        }

        // Quick action hero row
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Button(
                    onClick = onNavigateToScan,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Scan Fridge")
                }
                FilledTonalButton(
                    onClick = onNavigateToMeals,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.RestaurantMenu, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Plan Meals")
                }
            }
        }

        // KPI metrics grid
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                StatCard(
                    value = state.totalInStock.toString(),
                    label = "In Fridge",
                    onClick = onNavigateToFridge,
                    modifier = Modifier.weight(1f),
                )
                StatCard(
                    value = state.lowStockCount.toString(),
                    label = "Low Stock",
                    accentColor = BrandColors.Amber,
                    onClick = onNavigateToFridge,
                    modifier = Modifier.weight(1f),
                )
                StatCard(
                    value = state.shoppingRemainingCount.toString(),
                    label = "To Buy",
                    accentColor = BrandColors.Green900,
                    onClick = onNavigateToList,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        // Expiring soon section
        item {
            SectionHeader(
                title = "Expiring Soon",
                actionLabel = "View Fridge",
                onAction = onNavigateToFridge,
            )
            Spacer(Modifier.height(8.dp))
            if (state.expiringSoon.isEmpty()) {
                EmptyStateCard(
                    title = "Nothing expiring soon",
                    subtitle = "All tracked items are fresh for the next 4 days.",
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    state.expiringSoon.take(4).forEach { row ->
                        FridgeCard(onClick = onNavigateToFridge) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CategoryBadge(category = row.item.category)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(row.item.name, style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        text = "${IngredientNormalizer.formatQty(row.item.quantity)} in ${row.item.location.label}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                ExpiryBadge(daysLeft = row.daysLeft)
                            }
                        }
                    }
                }
            }
        }

        // Restock suggestions
        if (state.restockSuggestions.isNotEmpty()) {
            item {
                SectionHeader(
                    title = "Restock Suggestions",
                    actionLabel = "Shopping List",
                    onAction = onNavigateToList,
                )
                Spacer(Modifier.height(8.dp))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    state.restockSuggestions.take(4).forEach { suggestion ->
                        FridgeCard {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CategoryBadge(category = suggestion.category)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(suggestion.name, style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        text = suggestion.reason,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                FilledTonalButton(
                                    onClick = { viewModel.addRestockToList(suggestion) },
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("List")
                                }
                            }
                        }
                    }
                }
            }
        }

        // Cook with what you have
        item {
            SectionHeader(
                title = "Cook With What You Have",
                actionLabel = "All Meals",
                onAction = onNavigateToMeals,
            )
            Spacer(Modifier.height(8.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                state.cookableMeals.forEach { suggestion ->
                    FridgeCard(onClick = onNavigateToMeals) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(suggestion.meal.name, style = MaterialTheme.typography.titleMedium)
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = if (suggestion.missingCount == 0) BrandColors.Green100 else MaterialTheme.colorScheme.surfaceVariant,
                                ) {
                                    Text(
                                        text = if (suggestion.missingCount == 0) "Ready!" else "Missing ${suggestion.missingCount}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (suggestion.missingCount == 0) BrandColors.Green900 else MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            LinearProgressIndicator(
                                progress = { suggestion.coverage.toFloat() },
                                modifier = Modifier.fillMaxWidth(),
                                color = BrandColors.Green700,
                                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                text = "${(suggestion.coverage * 100).toInt()}% ingredients on hand · ${suggestion.meal.prepMinutes + suggestion.meal.cookMinutes} min",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }

        // Pantry insights breakdown
        if (state.categoryBreakdown.isNotEmpty()) {
            item {
                SectionHeader(title = "Pantry Insights")
                Spacer(Modifier.height(8.dp))
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val maxCount = (state.categoryBreakdown.maxOfOrNull { it.second } ?: 1).coerceAtLeast(1)
                        state.categoryBreakdown.take(5).forEach { (category, count) ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    text = category.label,
                                    style = MaterialTheme.typography.bodyMedium,
                                    modifier = Modifier.width(100.dp),
                                )
                                LinearProgressIndicator(
                                    progress = { count.toFloat() / maxCount.toFloat() },
                                    modifier = Modifier.weight(1f),
                                    color = category.iconColor,
                                    trackColor = category.badgeColor,
                                )
                                Text(
                                    text = count.toString(),
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }
            }
        }

        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable
private fun StatCard(
    value: String,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    accentColor: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.onSurface,
) {
    FridgeCard(onClick = onClick, modifier = modifier) {
        Column(
            modifier = Modifier.padding(14.dp),
            horizontalAlignment = Alignment.Start,
        ) {
            Text(
                text = value,
                style = MaterialTheme.typography.headlineMedium,
                color = accentColor,
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
