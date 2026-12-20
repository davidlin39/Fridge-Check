package com.fridgecheck.android.ui.screens

import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.ShoppingListItem
import com.fridgecheck.android.ui.components.CategoryBadge
import com.fridgecheck.android.ui.components.EmptyStateCard
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.QuantityStepper
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.ShoppingListViewModel

@Composable
fun ShoppingListScreen(
    viewModel: ShoppingListViewModel,
) {
    val state by viewModel.uiState.collectAsState()
    var newItemName by remember { mutableStateOf("") }
    var newItemCategory by remember { mutableStateOf(Category.PRODUCE) }
    var substitutionItem by remember { mutableStateOf<ShoppingListItem?>(null) }

    Column(modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column {
                        Text("Shopping List", style = MaterialTheme.typography.headlineMedium)
                        Text(
                            text = "${state.uncheckedCount} to buy · ${state.checkedCount} in cart",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    FilledTonalButton(
                        onClick = viewModel::autoFillRestockAndPlan,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Auto-fill")
                    }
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

            // Quick add bar
            item {
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedTextField(
                                value = newItemName,
                                onValueChange = { newItemName = it },
                                placeholder = { Text("Add grocery item…") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1f),
                            )
                            Button(
                                onClick = {
                                    viewModel.addManualItem(newItemName, newItemCategory)
                                    newItemName = ""
                                },
                                enabled = newItemName.isNotBlank(),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = "Add item")
                            }
                        }
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Category.entries.forEach { cat ->
                                FilterChip(
                                    selected = newItemCategory == cat,
                                    onClick = { newItemCategory = cat },
                                    label = { Text(cat.label) },
                                )
                            }
                        }
                    }
                }
            }

            if (state.sections.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "Your list is clear",
                        subtitle = "Add items above, tap Auto-fill to pull low staples & planned meals, or scan a recipe.",
                        actionLabel = "Auto-fill from fridge & meals",
                        onAction = viewModel::autoFillRestockAndPlan,
                    )
                }
            } else {
                state.sections.forEach { section ->
                    item(key = "header_${section.category.apiValue}") {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(top = 4.dp),
                        ) {
                            CategoryBadge(category = section.category, sizeDp = 28)
                            Text(section.label, style = MaterialTheme.typography.titleMedium)
                        }
                    }
                    items(section.items, key = { it.id }) { item ->
                        val swaps = remember(item.name) { viewModel.substitutionsFor(item) }
                        FridgeCard {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = item.checked,
                                    onCheckedChange = { viewModel.toggleChecked(item.id) },
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = item.name,
                                        style = MaterialTheme.typography.titleMedium,
                                        textDecoration = if (item.checked) TextDecoration.LineThrough else TextDecoration.None,
                                        color = if (item.checked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                                    )
                                    if (!item.reason.isNullOrBlank()) {
                                        Text(
                                            text = item.reason,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                                if (swaps.isNotEmpty()) {
                                    IconButton(
                                        onClick = { substitutionItem = item },
                                        modifier = Modifier.size(32.dp),
                                    ) {
                                        Icon(
                                            Icons.Rounded.SwapHoriz,
                                            contentDescription = "Ingredient substitutions",
                                            tint = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }
                                QuantityStepper(
                                    quantity = item.quantity,
                                    onDecrement = { viewModel.adjustQuantity(item.id, -1.0) },
                                    onIncrement = { viewModel.adjustQuantity(item.id, 1.0) },
                                )
                                IconButton(
                                    onClick = { viewModel.deleteItem(item.id) },
                                    modifier = Modifier.size(32.dp),
                                ) {
                                    Icon(
                                        Icons.Rounded.Delete,
                                        contentDescription = "Delete item",
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Sticky Checkout Bar when items are checked
        if (state.checkedCount > 0) {
            Surface(
                tonalElevation = 4.dp,
                shadowElevation = 6.dp,
                color = MaterialTheme.colorScheme.surface,
            ) {
                Button(
                    onClick = viewModel::checkoutChecked,
                    enabled = !state.isCheckingOut,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp)
                        .height(50.dp),
                ) {
                    if (state.isCheckingOut) {
                        CircularProgressIndicator(color = BrandColors.White, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                    } else {
                        Icon(Icons.Rounded.CheckCircle, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Checkout ${state.checkedCount} Checked Items → Fridge")
                    }
                }
            }
        }
    }

    substitutionItem?.let { item ->
        val suggestions = viewModel.substitutionsFor(item)
        AlertDialog(
            onDismissRequest = { substitutionItem = null },
            title = { Text("Substitutions for ${item.name}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    suggestions.forEach { s ->
                        Column {
                            Text(s.replacement, style = MaterialTheme.typography.titleSmall)
                            Text(
                                "${s.ratioNote} · ${s.flavorNote}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { substitutionItem = null }) { Text("Done") }
            },
        )
    }
}
