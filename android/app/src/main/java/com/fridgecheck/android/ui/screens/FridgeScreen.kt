package com.fridgecheck.android.ui.screens

import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AddShoppingCart
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.fridgecheck.android.domain.logic.InventoryLogic
import com.fridgecheck.android.domain.model.Category
import com.fridgecheck.android.domain.model.InventoryItem
import com.fridgecheck.android.domain.model.StorageLocation
import com.fridgecheck.android.ui.components.CategoryBadge
import com.fridgecheck.android.ui.components.EmptyStateCard
import com.fridgecheck.android.ui.components.ExpiryBadge
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.QuantityStepper
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.components.StockStatusPill
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.InventoryViewModel
import java.time.LocalDate

@Composable
fun FridgeScreen(
    viewModel: InventoryViewModel,
) {
    val state by viewModel.uiState.collectAsState()
    var editingItem by remember { mutableStateOf<InventoryItem?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    Scaffold(
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showAddDialog = true },
                containerColor = BrandColors.Green900,
                contentColor = BrandColors.White,
            ) {
                Icon(Icons.Rounded.Add, contentDescription = "Add inventory item")
            }
        },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("My Fridge", style = MaterialTheme.typography.headlineMedium)
                    Text(
                        text = "${state.items.size} of ${state.totalCount} items",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                StatusBanner(
                    message = state.error ?: state.message,
                    isError = state.error != null,
                    onDismiss = viewModel::clearBanner,
                )

                OutlinedTextField(
                    value = state.searchQuery,
                    onValueChange = viewModel::onSearchQueryChange,
                    placeholder = { Text("Search ingredients or aisles…") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )

                // Location + Staples filter chips
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    FilterChip(
                        selected = state.selectedLocation == null,
                        onClick = { viewModel.selectLocation(null) },
                        label = { Text("All") },
                    )
                    StorageLocation.entries.forEach { loc ->
                        FilterChip(
                            selected = state.selectedLocation == loc,
                            onClick = { viewModel.selectLocation(loc) },
                            label = { Text(loc.label) },
                        )
                    }
                    FilterChip(
                        selected = state.showStaplesOnly,
                        onClick = viewModel::toggleStaplesOnly,
                        label = { Text("Staples") },
                        leadingIcon = {
                            Icon(
                                Icons.Rounded.Star,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp),
                            )
                        },
                    )
                }
            }

            if (state.items.isEmpty() && !state.isLoading) {
                Box(modifier = Modifier.padding(16.dp)) {
                    EmptyStateCard(
                        title = "No items match",
                        subtitle = "Add items manually with + or scan your fridge to populate your inventory.",
                        actionLabel = "Add item",
                        onAction = { showAddDialog = true },
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 88.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(state.items, key = { it.id }) { item ->
                        val status = InventoryLogic.stockStatus(item)
                        val daysLeft = InventoryLogic.daysUntilExpiry(item.expiresAt)
                        FridgeCard(onClick = { editingItem = item }) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CategoryBadge(category = item.category)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text(item.name, style = MaterialTheme.typography.titleMedium)
                                        if (item.staple) {
                                            Icon(
                                                imageVector = Icons.Rounded.Star,
                                                contentDescription = "Staple item",
                                                tint = BrandColors.Amber,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        StockStatusPill(status)
                                        Text(
                                            text = item.location.label,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        if (daysLeft != null) {
                                            ExpiryBadge(daysLeft)
                                        }
                                    }
                                }
                                IconButton(
                                    onClick = { viewModel.addItemToShoppingList(item) },
                                    modifier = Modifier.size(32.dp),
                                ) {
                                    Icon(
                                        Icons.Rounded.AddShoppingCart,
                                        contentDescription = "Add to shopping list",
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                                QuantityStepper(
                                    quantity = item.quantity,
                                    onDecrement = { viewModel.adjustQuantity(item.id, -1.0) },
                                    onIncrement = { viewModel.adjustQuantity(item.id, 1.0) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAddDialog || editingItem != null) {
        ItemEditorDialog(
            initial = editingItem,
            onDismiss = {
                showAddDialog = false
                editingItem = null
            },
            onSave = { name, category, quantity, lowAt, location, staple, expiresAt ->
                viewModel.saveItem(
                    id = editingItem?.id,
                    name = name,
                    category = category,
                    quantity = quantity,
                    lowAt = lowAt,
                    location = location,
                    staple = staple,
                    expiresAt = expiresAt,
                )
                showAddDialog = false
                editingItem = null
            },
            onDelete = editingItem?.let { item ->
                {
                    viewModel.deleteItem(item.id)
                    editingItem = null
                }
            },
        )
    }
}

@Composable
private fun ItemEditorDialog(
    initial: InventoryItem?,
    onDismiss: () -> Unit,
    onSave: (String, Category, Double, Double, StorageLocation, Boolean, String?) -> Unit,
    onDelete: (() -> Unit)?,
) {
    var name by remember { mutableStateOf(initial?.name.orEmpty()) }
    var category by remember { mutableStateOf(initial?.category ?: Category.PRODUCE) }
    var location by remember { mutableStateOf(initial?.location ?: StorageLocation.FRIDGE) }
    var quantityText by remember { mutableStateOf((initial?.quantity ?: 1.0).toString()) }
    var lowAtText by remember { mutableStateOf((initial?.lowAt ?: 1.0).toString()) }
    var staple by remember { mutableStateOf(initial?.staple ?: false) }
    var expiresAtText by remember { mutableStateOf(initial?.expiresAt?.take(10).orEmpty()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial == null) "Add Item" else "Edit Item") },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Ingredient name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Text("Category", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Category.entries.forEach { cat ->
                        FilterChip(
                            selected = category == cat,
                            onClick = {
                                category = cat
                                if (initial == null) location = cat.defaultLocation
                            },
                            label = { Text(cat.label) },
                        )
                    }
                }

                Text("Location", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StorageLocation.entries.forEach { loc ->
                        FilterChip(
                            selected = location == loc,
                            onClick = { location = loc },
                            label = { Text(loc.label) },
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = quantityText,
                        onValueChange = { quantityText = it },
                        label = { Text("Quantity") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = lowAtText,
                        onValueChange = { lowAtText = it },
                        label = { Text("Low at") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }

                OutlinedTextField(
                    value = expiresAtText,
                    onValueChange = { expiresAtText = it },
                    label = { Text("Expires (YYYY-MM-DD, optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                // Quick expiry presets
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(3L to "+3d", 7L to "+7d", 14L to "+14d").forEach { (days, label) ->
                        FilterChip(
                            selected = false,
                            onClick = { expiresAtText = LocalDate.now().plusDays(days).toString() },
                            label = { Text(label) },
                        )
                    }
                    if (expiresAtText.isNotBlank()) {
                        FilterChip(
                            selected = false,
                            onClick = { expiresAtText = "" },
                            label = { Text("Clear") },
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Staple essential", style = MaterialTheme.typography.titleSmall)
                        Text(
                            "Auto-suggest restock when low or out",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(checked = staple, onCheckedChange = { staple = it })
                }

                if (onDelete != null) {
                    TextButton(onClick = onDelete) {
                        Icon(Icons.Rounded.Delete, contentDescription = null, tint = BrandColors.Red)
                        Spacer(Modifier.width(6.dp))
                        Text("Remove item", color = BrandColors.Red)
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val qty = quantityText.toDoubleOrNull() ?: 1.0
                    val low = lowAtText.toDoubleOrNull() ?: 1.0
                    val isoExp = expiresAtText.trim().takeIf { it.isNotEmpty() }?.let {
                        if (it.length == 10) "${it}T00:00:00Z" else it
                    }
                    onSave(name, category, qty, low, location, staple, isoExp)
                },
                colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
            ) {
                Text("Save")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}
