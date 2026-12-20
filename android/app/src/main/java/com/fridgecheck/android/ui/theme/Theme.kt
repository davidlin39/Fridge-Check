package com.fridgecheck.android.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val LightColorScheme = lightColorScheme(
    primary = BrandColors.Green900,
    onPrimary = BrandColors.White,
    primaryContainer = BrandColors.Green100,
    onPrimaryContainer = BrandColors.Green900,
    secondary = BrandColors.Green700,
    onSecondary = BrandColors.White,
    secondaryContainer = BrandColors.LightSelected,
    onSecondaryContainer = BrandColors.Green900,
    tertiary = BrandColors.Amber,
    onTertiary = BrandColors.White,
    tertiaryContainer = BrandColors.AmberSoft,
    onTertiaryContainer = BrandColors.Amber,
    background = BrandColors.LightBackground,
    onBackground = BrandColors.LightText,
    surface = BrandColors.LightSurface,
    onSurface = BrandColors.LightText,
    surfaceVariant = BrandColors.LightSurfaceElement,
    onSurfaceVariant = BrandColors.LightTextSecondary,
    outline = BrandColors.LightBorder,
    outlineVariant = BrandColors.LightBorder,
    error = BrandColors.Red,
    onError = BrandColors.White,
    errorContainer = BrandColors.RedSoft,
    onErrorContainer = BrandColors.Red,
)

private val DarkColorScheme = darkColorScheme(
    primary = BrandColors.Green300,
    onPrimary = BrandColors.DarkBackground,
    primaryContainer = BrandColors.Green900,
    onPrimaryContainer = BrandColors.Green100,
    secondary = BrandColors.Green500,
    onSecondary = BrandColors.White,
    secondaryContainer = BrandColors.DarkSelected,
    onSecondaryContainer = BrandColors.Green300,
    tertiary = BrandColors.Amber,
    onTertiary = BrandColors.DarkBackground,
    tertiaryContainer = BrandColors.DarkSurfaceElement,
    onTertiaryContainer = BrandColors.AmberSoft,
    background = BrandColors.DarkBackground,
    onBackground = BrandColors.DarkText,
    surface = BrandColors.DarkSurface,
    onSurface = BrandColors.DarkText,
    surfaceVariant = BrandColors.DarkSurfaceElement,
    onSurfaceVariant = BrandColors.DarkTextSecondary,
    outline = BrandColors.DarkBorder,
    outlineVariant = BrandColors.DarkBorder,
    error = BrandColors.Red,
    onError = BrandColors.White,
    errorContainer = BrandColors.DarkSurfaceElement,
    onErrorContainer = BrandColors.RedSoft,
)

val FridgeCheckShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
)

@Composable
fun FridgeCheckTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColorScheme else LightColorScheme
    MaterialTheme(
        colorScheme = colors,
        typography = FridgeCheckTypography,
        shapes = FridgeCheckShapes,
        content = content,
    )
}
