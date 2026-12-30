package au.sam.seamless

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ContactsScreen(vm: AppViewModel, mail: MailViewModel) {
    var query by rememberSaveable { mutableStateOf("") }
    var autoSaved by rememberSaveable { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf<Int?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var result by remember { mutableStateOf<ApiResult<List<ApiDirectoryContact>>?>(null) }

    LaunchedEffect(query, autoSaved, retry) {
        result = null
        if (query.isNotBlank()) delay(250)
        result = withContext(Dispatchers.IO) { vm.apiClient.contacts(vm.session.serverUrl, query.trim(), autoSaved) }
    }

    fun updateContact(contact: ApiDirectoryContact, trust: Boolean? = null) {
        saving = contact.id
        scope.launch {
            val response = withContext(Dispatchers.IO) {
                if (trust == null) vm.apiClient.keepContact(vm.session.serverUrl, contact.id)
                else vm.apiClient.setContactTrust(vm.session.serverUrl, contact.id, trust)
            }
            message = when (response) {
                is ApiResult.Ok -> {
                    retry++
                    when (trust) {
                        null -> "Contact kept."
                        true -> "Marked as trusted."
                        false -> "Trust removed."
                    }
                }
                is ApiResult.Failed -> response.message
                is ApiResult.Network -> response.message
                ApiResult.Unauthorized -> null
            }
            saving = null
        }
    }

    var trustedOnly by rememberSaveable { mutableStateOf(false) }
    var selected by remember { mutableStateOf<ApiDirectoryContact?>(null) }
    selected?.let { contact ->
        ContactSheet(mail, contact.label(), contact.emails, contact.phones, onClose = { selected = null }) {
            if (contact.trusted == true) Text("✓ Trusted", color = MaterialTheme.colorScheme.primary)
            if (autoSaved && contact.autoCreated) {
                TextButton(enabled = saving == null, onClick = { selected = null; updateContact(contact) }) { Text("Keep in My Contacts") }
            }
            if (contact.trusted != null && contact.sentCount < 3) {
                TextButton(enabled = saving == null, onClick = { selected = null; updateContact(contact, !contact.trusted) }) {
                    Text(if (contact.trusted) "Remove trust" else "Mark as trusted")
                }
            }
        }
    }
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Text("Contacts", Modifier.padding(horizontal = 20.dp, vertical = 12.dp), style = MaterialTheme.typography.headlineSmall)
        TextField(query, { query = it }, placeholder = { Text("Search contacts") }, singleLine = true,
            shape = CircleShape, leadingIcon = { Icon(Icons.Default.Search, null) },
            trailingIcon = { if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Default.Close, "Clear search") } },
            colors = TextFieldDefaults.colors(focusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
                unfocusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp))
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(!autoSaved, { autoSaved = false; message = null }, { Text("My Contacts") })
            FilterChip(autoSaved, { autoSaved = true; message = null }, { Text("Collected Contacts") })
            FilterChip(trustedOnly, { trustedOnly = !trustedOnly }, { Text("✓ Trusted") })
        }
        message?.let { Text(it, Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        when (val response = result) {
            null -> LinearProgressIndicator(Modifier.fillMaxWidth())
            is ApiResult.Ok -> {
                val contacts = remember(response, trustedOnly) {
                    response.value.filter { !trustedOnly || it.trusted == true }.sortedBy { it.label().lowercase() }
                }
                if (contacts.isEmpty()) Text(when {
                    query.isNotBlank() -> "No matching contacts"
                    trustedOnly -> "No trusted contacts here yet"
                    autoSaved -> "Recipients appear here after you send mail."
                    else -> "Tap a sender’s initials in the inbox to add a contact."
                }, Modifier.padding(20.dp))
                LazyColumn(Modifier.weight(1f)) {
                    items(contacts, key = { it.id }) { contact ->
                        val email = contact.emails.firstOrNull().orEmpty()
                        ListItem(
                            modifier = Modifier.clickable { selected = contact },
                            leadingContent = { ContactAvatar(contact.label(), email) },
                            headlineContent = { Text(contact.label(), maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium) },
                            supportingContent = {
                                val detail = if (email == contact.label()) contact.phones.firstOrNull()?.value.orEmpty() else email
                                Column {
                                    if (detail.isNotEmpty()) Text(detail, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    if (contact.trusted == true) Text("✓ Trusted", color = MaterialTheme.colorScheme.primary)
                                }
                            },
                            trailingContent = {
                                if (!mail.viewingMode && email.isNotBlank()) IconButton(onClick = {
                                    if (contact.emails.size > 1) selected = contact
                                    else mail.compose(ComposeRequest.New(to = listOf(ApiAddress(contact.displayName.orEmpty(), email))))
                                }) { Icon(Icons.Default.Email, "Compose to " + contact.label()) }
                            },
                        )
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

private fun ApiDirectoryContact.label() = displayName.orEmpty().ifBlank {
    emails.firstOrNull().orEmpty().ifBlank { phones.firstOrNull()?.value ?: "Unnamed contact" }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ContactSheet(
    mail: MailViewModel, name: String, emails: List<String>, phones: List<ApiDirectoryPhone> = emptyList(),
    onClose: () -> Unit, actions: @Composable () -> Unit,
) {
    val context = LocalContext.current
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ContactAvatar(name, emails.firstOrNull().orEmpty())
                Text(name, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                IconButton(onClick = onClose) { Icon(Icons.Default.Close, "Close contact") }
            }
            emails.filter { it.isNotBlank() }.forEach { address ->
                HorizontalDivider()
                Text(address, style = MaterialTheme.typography.bodyLarge)
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    if (!mail.viewingMode) TextButton(onClick = {
                        onClose()
                        mail.compose(ComposeRequest.New(to = listOf(ApiAddress(if (name == address) "" else name, address))))
                    }) { Icon(Icons.Default.Email, null); Text(" Compose") }
                    TextButton(onClick = {
                        onClose()
                        if (!mail.searchOpen) mail.openSearch()
                        mail.runSearch("contact:$address")
                    }) { Icon(Icons.Default.Search, null); Text(" Mail with") }
                }
            }
            phones.filter { it.value.isNotBlank() }.forEach { phone ->
                TextButton(onClick = {
                    val uri = android.net.Uri.fromParts("tel", phone.value, null)
                    try { context.startActivity(android.content.Intent(android.content.Intent.ACTION_DIAL, uri)) }
                    catch (_: android.content.ActivityNotFoundException) {
                        android.widget.Toast.makeText(context, "No dialer available", android.widget.Toast.LENGTH_SHORT).show()
                    }
                }) { Icon(Icons.Default.Call, null); Text(" " + phone.value) }
            }
            HorizontalDivider()
            actions()
        }
    }
}
