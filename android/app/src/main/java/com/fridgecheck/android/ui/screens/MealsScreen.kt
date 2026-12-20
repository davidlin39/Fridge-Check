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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fridgecheck.android.domain.logic.CookableFilter
import com.fridgecheck.android.domain.logic.IngredientNormalizer
import com.fridgecheck.android.domain.logic.MealPlannerLogic
import com.fridgecheck.android.domain.model.Meal
import com.fridgecheck.android.domain.model.MealSlot
import com.fridgecheck.android.ui.components.EmptyStateCard
import com.fridgecheck.android.ui.components.FridgeCard
import com.fridgecheck.android.ui.components.SectionHeader
import com.fridgecheck.android.ui.components.StatusBanner
import com.fridgecheck.android.ui.theme.BrandColors
import com.fridgecheck.android.ui.viewmodel.MealsViewModel

@Composable
fun MealsScreen(
    viewModel: MealsViewModel,
) {
    val state by viewModel.uiState.collectAsState()
    var showPlannerTab by remember { mutableStateOf(false) }
    var aiPrompt by remember { mutableStateOf("") }
    var selectedMeal by remember { mutableStateOf<Meal?>(null) }
    var planningMeal by remember { mutableStateOf<Meal?>(null) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column {
                Text("Meals & Planner", style = MaterialTheme.typography.headlineMedium)
                Text(
                    text = "Recipes ranked by your fridge, AI meal ideas, and weekly planning.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        // Sub-tab switcher: Recipes vs Weekly Planner
        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surfaceVariant,
            ) {
                Row(modifier = Modifier.padding(4.dp)) {
                    listOf(false to "Recipes & AI", true to "Weekly Planner").forEach { (isPlanner, label) ->
                        val selected = showPlannerTab == isPlanner
                        Surface(
                            onClick = { showPlannerTab = isPlanner },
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
                )
            }
        }

        if (!showPlannerTab) {
            // AI Recipe Generator Card
            item {
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = BrandColors.Green900)
                            Text("AI Recipe Generator", style = MaterialTheme.typography.titleMedium)
                        }
                        OutlinedTextField(
                            value = aiPrompt,
                            onValueChange = { aiPrompt = it },
                            placeholder = { Text("e.g. Quick high-protein chicken dinner…") },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Button(
                            onClick = { viewModel.generateAiRecipe(aiPrompt, servings = 4, maxMinutes = null) },
                            enabled = !state.isGenerating && aiPrompt.isNotBlank(),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            if (state.isGenerating) {
                                CircularProgressIndicator(color = BrandColors.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("Generating recipe…")
                            } else {
                                Text("Generate with AI")
                            }
                        }

                        state.generatedMeal?.let { gen ->
                            Surface(
                                onClick = { selectedMeal = gen },
                                shape = RoundedCornerShape(12.dp),
                                color = BrandColors.Green100,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(gen.name, style = MaterialTheme.typography.titleSmall, color = BrandColors.Green900)
                                        Text(
                                            "${gen.servings} servings · ${MealPlannerLogic.mealTotalMinutes(gen)} min · Tap to view",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = BrandColors.Green700,
                                        )
                                    }
                                    TextButton(onClick = { viewModel.saveRecipe(gen) }) {
                                        Text("Save", fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Cookable filter chips
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    CookableFilter.entries.forEach { filter ->
                        FilterChip(
                            selected = state.selectedFilter == filter,
                            onClick = { viewModel.selectFilter(filter) },
                            label = { Text(filter.label) },
                        )
                    }
                }
            }

            if (state.suggestions.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "No recipes match this filter",
                        subtitle = "Try switching filters or generating a new recipe with AI.",
                    )
                }
            } else {
                items(state.suggestions, key = { it.meal.id }) { suggestion ->
                    FridgeCard(onClick = { selectedMeal = suggestion.meal }) {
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
                            Spacer(Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "${suggestion.meal.servings} srv · ${MealPlannerLogic.mealTotalMinutes(suggestion.meal)} min",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    TextButton(onClick = { planningMeal = suggestion.meal }) {
                                        Icon(Icons.Rounded.CalendarMonth, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Plan")
                                    }
                                    TextButton(onClick = { viewModel.addMissingIngredientsToList(suggestion.meal) }) {
                                        Icon(Icons.Rounded.ShoppingCart, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("+ Missing")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            // Weekly Meal Planner
            item {
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            IconButton(onClick = { viewModel.shiftWeek(-1) }) {
                                Icon(Icons.Rounded.ChevronLeft, contentDescription = "Previous week")
                            }
                            Text(
                                text = "Week of ${state.selectedWeekStart}",
                                style = MaterialTheme.typography.titleMedium,
                            )
                            IconButton(onClick = { viewModel.shiftWeek(1) }) {
                                Icon(Icons.Rounded.ChevronRight, contentDescription = "Next week")
                            }
                        }
                        Button(
                            onClick = viewModel::generateShoppingListFromPlan,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Icon(Icons.Rounded.ShoppingCart, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Generate Shopping List from Plan")
                        }
                    }
                }
            }

            items((0..6).toList()) { dayIndex ->
                val dayLabel = MealPlannerLogic.dayLabels[dayIndex]
                val dayEntries = state.activePlan?.entries?.filter { it.day == dayIndex }.orEmpty()
                FridgeCard {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(dayLabel, style = MaterialTheme.typography.titleMedium)
                            TextButton(
                                onClick = {
                                    planningMeal = state.suggestions.firstOrNull()?.meal ?: MealPlannerLogic.mealCatalog.first()
                                },
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Text("Add meal")
                            }
                        }
                        if (dayEntries.isEmpty()) {
                            Text(
                                text = "No meals planned",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else {
                            dayEntries.forEach { entry ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(entry.meal.name, style = MaterialTheme.typography.titleSmall)
                                        Text(
                                            text = "${entry.slot.label} · ${entry.servings} servings" +
                                                if (entry.cookedAt != null) " · Cooked" else "",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = if (entry.cookedAt != null) BrandColors.Green700 else MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    if (entry.cookedAt == null) {
                                        FilledTonalButton(
                                            onClick = { viewModel.markEntryCooked(entry) },
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                        ) {
                                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, modifier = Modifier.size(14.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("Cooked", style = MaterialTheme.typography.labelSmall)
                                        }
                                    }
                                    IconButton(onClick = { viewModel.removePlanEntry(entry.id) }) {
                                        Icon(Icons.Rounded.Close, contentDescription = "Remove planned meal", modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    selectedMeal?.let { meal ->
        val comparison = viewModel.compareMeal(meal)
        AlertDialog(
            onDismissRequest = { selectedMeal = null },
            title = { Text(meal.name) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    meal.description?.let {
                        Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(
                        "${meal.servings} servings · ${MealPlannerLogic.mealTotalMinutes(meal)} min",
                        style = MaterialTheme.typography.labelMedium,
                    )
                    Text("Ingredients", style = MaterialTheme.typography.titleSmall)
                    comparison.forEach { row ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                "${IngredientNormalizer.formatQty(row.ingredient.quantity)} × ${row.ingredient.name}",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = if (row.covered) "Have" else "Need ${IngredientNormalizer.formatQty(row.missing)}",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (row.covered) BrandColors.Green700 else BrandColors.Amber,
                            )
                        }
                    }
                    if (meal.instructions.isNotEmpty()) {
                        Spacer(Modifier.height(4.dp))
                        Text("Instructions", style = MaterialTheme.typography.titleSmall)
                        meal.instructions.forEachIndexed { idx, step ->
                            Text("${idx + 1}. $step", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.addMissingIngredientsToList(meal)
                        selectedMeal = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                ) {
                    Text("Add Missing to List")
                }
            },
            dismissButton = {
                Row {
                    TextButton(
                        onClick = {
                            planningMeal = meal
                            selectedMeal = null
                        },
                    ) { Text("Plan") }
                    TextButton(onClick = { selectedMeal = null }) { Text("Close") }
                }
            },
        )
    }

    planningMeal?.let { mealToPlan ->
        var chosenDay by remember { mutableIntStateOf(0) }
        var chosenSlot by remember { mutableStateOf(MealSlot.DINNER) }
        var chosenMeal by remember { mutableStateOf(mealToPlan) }
        val allMeals = (state.savedRecipes + MealPlannerLogic.mealCatalog).distinctBy { it.name.lowercase() }

        AlertDialog(
            onDismissRequest = { planningMeal = null },
            title = { Text("Add to Weekly Plan") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Recipe", style = MaterialTheme.typography.labelMedium)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        allMeals.forEach { m ->
                            FilterChip(
                                selected = chosenMeal.id == m.id,
                                onClick = { chosenMeal = m },
                                label = { Text(m.name) },
                            )
                        }
                    }
                    Text("Day", style = MaterialTheme.typography.labelMedium)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MealPlannerLogic.dayLabels.forEachIndexed { idx, label ->
                            FilterChip(
                                selected = chosenDay == idx,
                                onClick = { chosenDay = idx },
                                label = { Text(label) },
                            )
                        }
                    }
                    Text("Meal Slot", style = MaterialTheme.typography.labelMedium)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MealSlot.entries.forEach { slot ->
                            FilterChip(
                                selected = chosenSlot == slot,
                                onClick = { chosenSlot = slot },
                                label = { Text(slot.label) },
                            )
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.addMealToPlan(chosenMeal, chosenDay, chosenSlot)
                        planningMeal = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandColors.Green900),
                ) {
                    Text("Add to Plan")
                }
            },
            dismissButton = {
                TextButton(onClick = { planningMeal = null }) { Text("Cancel") }
            },
        )
    }
}
