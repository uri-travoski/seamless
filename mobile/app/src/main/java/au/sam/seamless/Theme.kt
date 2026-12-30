package au.sam.seamless

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Keep Material controls on the same cobalt and slate palette as the inbox.
private val Light = lightColorScheme(
    primary = Color(0xFF2563EB), onPrimary = Color.White,
    primaryContainer = Color(0xFFE8F1FB), onPrimaryContainer = Color(0xFF12508F),
    secondary = Color(0xFF1D4ED8), onSecondary = Color.White,
    secondaryContainer = Color(0xFFEFF6FF), onSecondaryContainer = Color(0xFF1E40AF),
    surfaceContainerLow = Color(0xFFF8FAFC), surfaceContainerHighest = Color(0xFFF1F5F9),
    background = Color.White, onBackground = Color(0xFF111827),
    surface = Color.White, onSurface = Color(0xFF111827),
    surfaceVariant = Color(0xFFEDF1F7), onSurfaceVariant = Color(0xFF475569),
    surfaceContainer = Color(0xFFF2F6FC), surfaceContainerHigh = Color(0xFFEAF1FB),
    outline = Color(0xFF64748B), outlineVariant = Color(0xFFE5E7EB),
    error = Color(0xFFB3261E),
)
private val Dark = darkColorScheme(
    primary = Color(0xFF3D8DE0), onPrimary = Color.White,
    primaryContainer = Color(0xFF1B3150), onPrimaryContainer = Color(0xFF9CC8F5),
    secondary = Color(0xFF93C5FD), onSecondary = Color(0xFF0F172A),
    secondaryContainer = Color(0xFF1E3554), onSecondaryContainer = Color(0xFFBFDBFE),
    surfaceContainerLow = Color(0xFF162032), surfaceContainerHighest = Color(0xFF293548),
    background = Color(0xFF111827), onBackground = Color(0xFFE6EDF7),
    surface = Color(0xFF111827), onSurface = Color(0xFFE6EDF7),
    surfaceVariant = Color(0xFF2B2F36), onSurfaceVariant = Color(0xFFBAC7D8),
    surfaceContainer = Color(0xFF1E293B), surfaceContainerHigh = Color(0xFF242932),
    outline = Color(0xFF8E918F), outlineVariant = Color(0xFF475569),
    error = Color(0xFFF2B8B5),
)

@Composable
fun SeamlessTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}
