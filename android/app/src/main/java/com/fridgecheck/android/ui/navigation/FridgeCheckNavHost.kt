package com.fridgecheck.android.ui.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Kitchen
import androidx.compose.material.icons.rounded.RestaurantMenu
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.fridgecheck.android.ui.screens.AuthScreen
import com.fridgecheck.android.ui.screens.FridgeScreen
import com.fridgecheck.android.ui.screens.HomeScreen
import com.fridgecheck.android.ui.screens.MealsScreen
import com.fridgecheck.android.ui.screens.ScanScreen
import com.fridgecheck.android.ui.screens.SettingsScreen
import com.fridgecheck.android.ui.screens.ShoppingListScreen
import com.fridgecheck.android.ui.viewmodel.AuthViewModel

sealed class TabRoute(val route: String, val label: String, val icon: ImageVector) {
    data object Home : TabRoute("home", "Home", Icons.Rounded.Home)
    data object Fridge : TabRoute("fridge", "Fridge", Icons.Rounded.Kitchen)
    data object Scan : TabRoute("scan", "Scan", Icons.Rounded.CameraAlt)
    data object Meals : TabRoute("meals", "Meals", Icons.Rounded.RestaurantMenu)
    data object List : TabRoute("list", "List", Icons.Rounded.ShoppingCart)

    companion object {
        val all = listOf(Home, Fridge, Scan, Meals, List)
    }
}

private const val SETTINGS_ROUTE = "settings"

@Composable
fun FridgeCheckRoot(
    authViewModel: AuthViewModel = hiltViewModel(),
) {
    val authState by authViewModel.uiState.collectAsState()

    if (authState.session == null) {
        AuthScreen(viewModel = authViewModel)
        return
    }

    val navController = rememberNavController()
    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStackEntry?.destination?.route
    val showBottomBar = currentRoute != SETTINGS_ROUTE

    fun navigateTab(route: String) {
        navController.navigate(route) {
            popUpTo(navController.graph.findStartDestination().id) {
                saveState = true
            }
            launchSingleTop = true
            restoreState = true
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(
                    containerColor = MaterialTheme.colorScheme.surface,
                ) {
                    TabRoute.all.forEach { tab ->
                        val selected = currentRoute == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = { navigateTab(tab.route) },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = TabRoute.Home.route,
            modifier = Modifier.padding(innerPadding),
        ) {
            composable(TabRoute.Home.route) {
                HomeScreen(
                    viewModel = hiltViewModel(),
                    onNavigateToFridge = { navigateTab(TabRoute.Fridge.route) },
                    onNavigateToScan = { navigateTab(TabRoute.Scan.route) },
                    onNavigateToMeals = { navigateTab(TabRoute.Meals.route) },
                    onNavigateToList = { navigateTab(TabRoute.List.route) },
                    onNavigateToSettings = { navController.navigate(SETTINGS_ROUTE) },
                )
            }
            composable(TabRoute.Fridge.route) {
                FridgeScreen(viewModel = hiltViewModel())
            }
            composable(TabRoute.Scan.route) {
                ScanScreen(viewModel = hiltViewModel())
            }
            composable(TabRoute.Meals.route) {
                MealsScreen(viewModel = hiltViewModel())
            }
            composable(TabRoute.List.route) {
                ShoppingListScreen(viewModel = hiltViewModel())
            }
            composable(SETTINGS_ROUTE) {
                SettingsScreen(
                    viewModel = hiltViewModel(),
                    onBack = { navController.popBackStack() },
                )
            }
        }
    }
}
