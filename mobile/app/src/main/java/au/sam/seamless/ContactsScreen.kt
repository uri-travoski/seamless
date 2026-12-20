package au.sam.seamless

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

@Composable
fun ContactsScreen(vm: AppViewModel, mail: MailViewModel) {
    var query by rememberSaveable { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var result by remember { mutableStateOf<ApiResult<List<ApiDirectoryContact>>?>(null) }

    LaunchedEffect(query, retry) {
        result = null
        if (query.isNotBlank()) delay(250)
        result = withContext(Dispatchers.IO) { vm.apiClient.contacts(vm.session.serverUrl, query.trim()) }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Text(
            "Contacts", modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
            style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold,
        )
        OutlinedTextField(
            query, { query = it }, label = { Text("Search contacts") }, singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )
        when (val response = result) {
            null -> LinearProgressIndicator(Modifier.fillMaxWidth())
            is ApiResult.Ok -> {
                if (response.value.isEmpty()) {
                    Text(if (query.isBlank()) "No contacts yet" else "No matching contacts", Modifier.padding(20.dp))
                }
                LazyColumn(Modifier.weight(1f)) {
                    items(response.value, key = { it.id }) { contact ->
                        ListItem(headlineContent = { Text(contact.displayName.orEmpty().ifBlank {
                            contact.emails.firstOrNull().orEmpty().ifBlank { "Unnamed contact" }
                        }) })
                        contact.emails.forEach { email ->
                            ListItem(
                                headlineContent = { Text(email) },
                                trailingContent = {
                                    if (!mail.viewingMode) IconButton(onClick = {
                                        mail.compose(ComposeRequest.New(to = listOf(ApiAddress(contact.displayName.orEmpty(), email))))
                                    }) { Icon(Icons.Filled.Edit, "Compose to $email") }
                                },
                            )
                        }
                        HorizontalDivider()
                    }
                }
            }
            else -> {
                Text(
                    when (response) {
                        is ApiResult.Failed -> response.message
                        is ApiResult.Network -> response.message
                        else -> "Sign in to load contacts."
                    },
                    modifier = Modifier.padding(20.dp), color = MaterialTheme.colorScheme.error,
                )
                TextButton(onClick = { retry++ }, modifier = Modifier.padding(horizontal = 12.dp)) { Text("Retry") }
            }
        }
    }
}
