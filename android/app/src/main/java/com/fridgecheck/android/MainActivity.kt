package com.fridgecheck.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.fridgecheck.android.ui.navigation.FridgeCheckRoot
import com.fridgecheck.android.ui.theme.FridgeCheckTheme
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            FridgeCheckTheme {
                FridgeCheckRoot()
            }
        }
    }
}
