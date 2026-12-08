package au.sam.seamless

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.util.Date

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(mail: MailViewModel, onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    LaunchedEffect(mail) { mail.loadNotifications() }
    val summary = mail.notifications
    val snack = remember { SnackbarHostState() }
    LaunchedEffect(mail) { mail.snacks.collect { snack.showSnackbar(it.message) } }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Notifications") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                },
                actions = {
                    IconButton(onClick = mail::loadNotifications, enabled = !mail.notificationsLoading) {
                        Icon(Icons.Filled.Refresh, "Refresh notifications")
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snack) },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            if (mail.notificationsLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
            mail.notificationsError?.let {
                Text(it, Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error)
            }
            if (summary.latest.isEmpty() && !mail.notificationsLoading && mail.notificationsError == null) {
                Text("You're all caught up.", Modifier.padding(16.dp))
            }
            if (summary.latest.isNotEmpty()) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("${summary.unread} unread", Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
                    TextButton(onClick = { mail.markNotificationsRead() }, enabled = summary.unread > 0) {
                        Text("Mark all read")
                    }
                }
                LazyColumn(Modifier.weight(1f)) {
                    items(summary.latest, key = { it.id }) { notification ->
                        NotificationEntry(notification) {
                            val messageId = notification.messageId
                            if (messageId == null) {
                                if (!notification.read) mail.markNotificationsRead(notification.id)
                            } else {
                                mail.openTarget(OpenTarget.Message(messageId)) {
                                    if (!notification.read) mail.markNotificationsRead(notification.id)
                                    onBack()
                                }
                            }
                        }
                        HorizontalDivider()
                    }
                }
            }
        }
    }
}

@Composable
private fun NotificationEntry(notification: ApiNotification, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val icon = when {
        notification.emailOpen -> Icons.Filled.Visibility
        notification.type == "mail.received" || notification.type == "disposable.received" -> Icons.Filled.Email
        else -> Icons.Filled.Notifications
    }
    val openGreen = if (colors.surface.luminance() < 0.5f) Color(0xFF79D895) else Color(0xFF257846)
    Row(
        Modifier.fillMaxWidth()
            .clickable(enabled = !notification.read || notification.messageId != null, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(icon, if (notification.emailOpen) "Email open" else null, tint = if (notification.emailOpen) openGreen else colors.primary)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            val title = if (notification.count > 1) "${notification.title} · ×${notification.count}" else notification.title
            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = if (notification.read) FontWeight.Normal else FontWeight.SemiBold)
            if (notification.body.isNotBlank()) Text(notification.body, style = MaterialTheme.typography.bodySmall)
            if (notification.updatedAt > 0) {
                val stamp = remember(notification.updatedAt) { DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(notification.updatedAt)) }
                Text(stamp, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
            }
        }
        if (!notification.read) Badge()
    }
}
