package au.sam.seamless

import androidx.compose.material3.SwipeToDismissBoxState

import androidx.compose.ui.layout.onSizeChanged

import androidx.compose.runtime.mutableFloatStateOf

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.runtime.saveable.rememberSaveable

fun parseColor(hex: String, fallback: Color): Color =
    runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)

private enum class MailDestination { Inbox, Search, Contacts, More }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(vm: AppViewModel) {
    val mail = vm.mail ?: return
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(mail, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { mail.liveUpdates() }
    }
    var destination by rememberSaveable { mutableStateOf(MailDestination.Inbox) }
    val current = if (mail.searchOpen) MailDestination.Search else destination
    val showNavigation = vm.overlay == Overlay.None && mail.conversation == null && mail.composer == null
    BackHandler(showNavigation && !mail.searchOpen && destination != MailDestination.Inbox) {
        destination = MailDestination.Inbox
    }
    var help by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize()) {
        when (vm.overlay) {
            Overlay.Settings -> SettingsScreen(vm, mail) { vm.overlay = Overlay.None }
            Overlay.Labels -> LabelsScreen(mail) { vm.overlay = Overlay.None }
            Overlay.Notifications -> NotificationsScreen(mail) { vm.overlay = Overlay.None }
            Overlay.None -> {
                Column(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f)) {
                        when (current) {
                            MailDestination.Inbox, MailDestination.Search -> MailHome(mail) { vm.overlay = Overlay.Notifications }
                            MailDestination.Contacts -> ContactsScreen(vm, mail)
                            MailDestination.More -> MoreScreen(
                                vm, mail, close = { destination = MailDestination.Inbox },
                                onSettings = { vm.overlay = Overlay.Settings },
                                onLabels = { vm.overlay = Overlay.Labels },
                                onHelp = { help = true },
                            )
                        }
                        if (mail.pendingSends.isNotEmpty() && showNavigation) {
                            PendingSendBars(mail, { vm.overlay = Overlay.None }, Modifier.align(Alignment.BottomCenter))
                        }
                    }
                    HorizontalDivider(thickness = androidx.compose.ui.unit.Dp.Hairline)
                    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface)
                        .navigationBarsPadding().selectableGroup()) {
                        MailDestination.entries.forEach { tab ->
                            val icon = when (tab) {
                                MailDestination.Inbox -> Icons.Filled.Inbox
                                MailDestination.Search -> Icons.Filled.Search
                                MailDestination.Contacts -> Icons.Filled.Contacts
                                MailDestination.More -> Icons.Filled.MoreHoriz
                            }
                            val active = tab == current
                            val tint = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                            Column(Modifier.weight(1f).heightIn(min = 60.dp).selectable(
                                selected = active, role = Role.Tab, onClick = {
                                    mail.clearSelection()
                                    if (tab == MailDestination.Search) {
                                        if (!mail.searchOpen) {
                                            destination = MailDestination.Inbox
                                            mail.openSearch()
                                        }
                                    } else {
                                        if (mail.searchOpen) mail.closeSearch()
                                        destination = tab
                                        if (tab == MailDestination.Inbox && (mail.folder != "u:inbox" || mail.quick != Quick.All)) {
                                            mail.chooseFolder("u:inbox")
                                        }
                                    }
                                }),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                            ) {
                                Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
                                Text(tab.name, color = tint, fontSize = 12.sp, lineHeight = 16.sp,
                                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
                            }
                        }
                    }
                }
                mail.conversation?.let { conv -> ConversationScreen(mail, conv, vm.apiClient, vm.session) }
                mail.composer?.let { ComposeScreen(it) }
            }
        }
        if (mail.pendingSends.isNotEmpty() && !showNavigation) PendingSendBars(mail, { vm.overlay = Overlay.None }, Modifier.align(Alignment.BottomCenter))
    }
    if (help) HelpDialog(vm.session.serverUrl) { help = false }
    if (vm.askNotifications) NotificationAsk(vm)
}

/** Explains why Seamless wants to notify, then asks Android. Shown once after the first sign-in (Android 13+). */
@Composable
private fun NotificationAsk(vm: AppViewModel) {
    val launcher = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { vm.notificationsAsked() }
    AlertDialog(
        onDismissRequest = vm::notificationsAsked,
        title = { Text("Get notified about new mail?") },
        text = { Text("Seamless can tell you when mail arrives and when one of your mailboxes stops working. You can pick which mailboxes, hide the message text, or turn it off any time in Settings.") },
        confirmButton = {
            TextButton(onClick = {
                if (android.os.Build.VERSION.SDK_INT >= 33) launcher.launch(android.Manifest.permission.POST_NOTIFICATIONS) else vm.notificationsAsked()
            }) { Text("Continue") }
        },
        dismissButton = { TextButton(onClick = vm::notificationsAsked) { Text("Not now") } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MailHome(mail: MailViewModel, onNotifications: () -> Unit) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(mail) {
        mail.snacks.collectLatest { s ->
            val r = snackbar.showSnackbar(s.message, actionLabel = s.undoLabel, duration = SnackbarDuration.Long, withDismissAction = s.undoLabel == null)
            if (r == SnackbarResult.ActionPerformed) s.onUndo?.invoke()
        }
    }
    var sheet by remember { mutableStateOf<Sheet?>(null) }
    var alertOpen by remember { mutableStateOf(false) }
    LaunchedEffect(mail.alertRequest, mail.alert) { if (mail.alertRequest && mail.alert != null) { alertOpen = true; mail.alertRequest = false } }
    val selecting = mail.selection.isNotEmpty()
    BackHandler(enabled = selecting && !mail.searchOpen) { mail.clearSelection() }

    Box(Modifier.fillMaxSize()) {
        Scaffold(
            snackbarHost = { SnackbarHost(snackbar) },
            containerColor = MaterialTheme.colorScheme.background,
            contentWindowInsets = WindowInsets(0),
            floatingActionButton = {
                if (!selecting && !mail.searchOpen) {
                    val off = mail.viewingMode
                    FloatingActionButton(
                        onClick = mail::composeNew, shape = CircleShape, modifier = Modifier.size(52.dp),
                        containerColor = if (off) MaterialTheme.colorScheme.surfaceContainerHighest else MaterialTheme.colorScheme.primary,
                        contentColor = if (off) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onPrimary,
                    ) {
                        Icon(Icons.Filled.Edit, if (off) "Compose (off in viewing mode)" else "Compose a new message")
                    }
                }
            },
        ) { pad ->
            Column(Modifier.fillMaxSize().padding(pad)) {
                if (selecting) SelectionBar(mail, onSheet = { sheet = it })
                else TopBar(mail, onScope = { mail.pickerOpen = true }, onNotifications = onNotifications)
                QuickChips(mail)
                mail.alert?.let { AlertBanner(it) { alertOpen = true } }
                mail.bannerOffer?.let { o -> OfferBanner(o) { action -> mail.answerOffer(o, action) } }
                if (mail.viewingMode) NoticeBanner("Viewing mode: this server is not sending mail, so Compose and Send are off.")
                EmailList(mail, mail.main, mail.mainItems, mail.mainStatus, mail::refresh, mail::loadMore, summary = null, empty = "Nothing here")
            }
        }
        if (mail.searchOpen) SearchScreen(mail, onSheet = { sheet = it })
    }

    if (mail.pickerOpen) ScopeSheet(mail)
    sheet?.let { SelectionSheets(mail, it) { sheet = null } }
    if (alertOpen) mail.alert?.let { AlertDialogView(it) { alertOpen = false } }
}

enum class Sheet { Label, Snooze, Move }

// ---------------------------------------------------------------- top bar

@Composable
private fun TopBar(mail: MailViewModel, onScope: () -> Unit, onNotifications: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 16.dp, end = 6.dp).height(60.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).heightIn(min = 48.dp).clickable(onClickLabel = "Change mailbox", onClick = onScope),
            verticalAlignment = Alignment.CenterVertically) {
            Text(mail.folderTitle, fontSize = 21.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.widthIn(max = 124.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.width(6.dp))
            val category = mail.overview?.categories?.find { "category:${it.id}" == mail.scopeId }
            val account = mail.overview?.mailboxes?.find { "account:${it.id}" == mail.scopeId }
            if (account != null) Box(Modifier.size(9.dp).background(parseColor(account.color, colors.primary), CircleShape))
            else Icon(scopeGlyph(category?.key ?: "unified"), null, Modifier.size(18.dp), tint = colors.onSurface)
            Spacer(Modifier.width(5.dp))
            Text(mail.scopeTitle, Modifier.weight(1f, fill = false), color = colors.onSurfaceVariant,
                fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Icon(Icons.Filled.ArrowDropDown, null, tint = colors.onSurfaceVariant)
            if (mail.problemAccounts.isNotEmpty()) Icon(Icons.Filled.Warning, "Mailbox problem", Modifier.size(16.dp), tint = ProblemRed)
        }
        IconButton(onClick = mail::openSearch) { Icon(Icons.Filled.Search, "Search mail") }
        IconButton(onClick = onNotifications) {
            val count = mail.notifications.unread
            BadgedBox(badge = { if (count > 0) Badge(containerColor = colors.primary) }) {
                Icon(Icons.Filled.NotificationsNone, if (count > 0) "Notifications, $count unread" else "Notifications",
                    tint = colors.onSurfaceVariant)
            }
        }
    }
}

val ProblemRed = Color(0xFFD93025)

@Composable
private fun QuickChips(mail: MailViewModel) {
    val scroll = rememberScrollState()
    val unread = mail.folders.firstOrNull { it.id == mail.folder }?.unreadEmails ?: 0
    Box(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().horizontalScroll(scroll).padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            QChip("All", mail.quick == Quick.All) { mail.chooseQuick(Quick.All) }
            QChip(if (unread > 0) "Unread ($unread)" else "Unread", mail.quick == Quick.Unread) { mail.chooseQuick(Quick.Unread) }
            QChip("Attachments", mail.quick == Quick.Attachments) { mail.chooseQuick(Quick.Attachments) }
            if (!mail.viewingMode && mail.views.none { it.query == "is:waiting" }) {
                val waiting = Quick.View(-1, "Waiting", "is:waiting")
                QChip(waiting.name, mail.quick == waiting) { mail.chooseQuick(waiting) }
            }
            if (mail.views.none { it.query == "is:starred" }) {
                val starred = Quick.View(-2, "Starred", "is:starred")
                QChip(starred.name, mail.quick == starred) { mail.chooseQuick(starred) }
            }
            mail.views.forEach { v ->
                val q = Quick.View(v.id, v.name, v.query)
                QChip(if (v.query == "is:waiting") "Waiting" else v.name, mail.quick == q) { mail.chooseQuick(q) }
            }
        }
        if (scroll.canScrollForward) Box(Modifier.align(Alignment.CenterEnd).size(24.dp, 40.dp)
            .background(Brush.horizontalGradient(listOf(Color.Transparent, MaterialTheme.colorScheme.surface))))
    }
    HorizontalDivider(thickness = androidx.compose.ui.unit.Dp.Hairline)
}

@Composable
private fun QChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.heightIn(min = 46.dp).selectable(selected, role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center) {
        Row(Modifier.heightIn(min = 31.dp).clip(CircleShape)
            .background(if (selected) colors.primary else colors.surfaceContainerHighest)
            .padding(horizontal = 11.dp), verticalAlignment = Alignment.CenterVertically) {
            val tint = if (selected) colors.onPrimary else colors.onSurfaceVariant
            if (label == "Attachments") Icon(Icons.Filled.AttachFile, null, Modifier.size(15.dp), tint = tint)
            Text(label, color = tint, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1)
        }
    }
}

// ---------------------------------------------------------------- banners

@Composable
private fun AlertBanner(a: ApiAlert, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().background(ProblemRed).clickable(onClickLabel = "Show details", onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp)
            .semantics { contentDescription = "Critical alert: ${a.title}. Tap for details." },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Warning, null, tint = Color.White)
        Spacer(Modifier.width(12.dp))
        Text(a.title, color = Color.White, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Text("Details", color = Color.White, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun NoticeBanner(text: String) {
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondaryContainer).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.Info, null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
        Spacer(Modifier.width(12.dp))
        Text(text, color = MaterialTheme.colorScheme.onSecondaryContainer, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun AlertDialogView(a: ApiAlert, onDismiss: () -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val uri = LocalUriHandler.current
    val server = (ctx.applicationContext as SeamlessApp).session.serverUrl
    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(Icons.Filled.Warning, null, tint = ProblemRed) },
        title = { Text(a.title) },
        text = { Text(a.body.ifBlank { "Seamless needs your attention." }) },
        confirmButton = {
            if (a.link != null) TextButton(onClick = { uri.openUri(server + a.link); onDismiss() }) { Text("Fix it") }
            else TextButton(onClick = onDismiss) { Text("OK") }
        },
        dismissButton = { if (a.link != null) TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

// ---------------------------------------------------------------- selection bar and sheets

@Composable
private fun SelectionBar(mail: MailViewModel, onSheet: (Sheet) -> Unit) {
    val items = (if (mail.searchOpen) mail.resultItems else mail.mainItems).filter { it.id in mail.selection }
    val anyUnread = items.any { it.unread }
    var menu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().statusBarsPadding().height(60.dp).background(MaterialTheme.colorScheme.surfaceContainerHigh), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = mail::clearSelection) { Icon(Icons.Filled.Close, "Cancel selection") }
        Text("${mail.selection.size}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
        IconButton(onClick = { mail.act("archive", mail.selection) }) { Icon(Icons.Filled.Archive, "Archive") }
        IconButton(onClick = { mail.act("delete", mail.selection) }) { Icon(Icons.Filled.Delete, "Delete") }
        IconButton(onClick = { mail.act(if (anyUnread) "read" else "unread", mail.selection) }) {
            Icon(if (anyUnread) Icons.Filled.MarkEmailRead else Icons.Filled.MarkEmailUnread, if (anyUnread) "Mark as read" else "Mark as unread")
        }
        Box {
            IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More actions") }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text("Label as…") }, onClick = { menu = false; onSheet(Sheet.Label) })
                DropdownMenuItem(text = { Text("Snooze…") }, onClick = { menu = false; onSheet(Sheet.Snooze) })
                DropdownMenuItem(text = { Text("Move to…") }, onClick = { menu = false; onSheet(Sheet.Move) })
                DropdownMenuItem(text = { Text("Select all") }, onClick = { menu = false; mail.selectAll() })
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SelectionSheets(mail: MailViewModel, sheet: Sheet, close: () -> Unit) {
    ModalBottomSheet(onDismissRequest = close) {
        Column(Modifier.padding(bottom = 24.dp).navigationBarsPadding()) {
            when (sheet) {
                Sheet.Label -> {
                    SheetTitle("Label as")
                    if (mail.labels.isEmpty()) Text("You have no labels yet. Create them in the web app.", Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    mail.labels.forEach { l ->
                        SheetRow(l.name, dotColor = parseColor(l.color, MaterialTheme.colorScheme.primary)) {
                            mail.act("label", mail.selection, value = l.id.toLong()); close()
                        }
                    }
                }
                Sheet.Snooze -> {
                    SheetTitle("Snooze until")
                    SnoozePreset.entries.forEach { p ->
                        SheetRow(p.displayTitle()) { mail.act("snooze", mail.selection, value = mail.snoozeUntil(p)); close() }
                    }
                }
                Sheet.Move -> {
                    SheetTitle("Move to")
                    mail.folders.filter { it.id != mail.folder && it.role in MOVE_ROLES }.forEach { f ->
                        SheetRow(f.name) { mail.act("move", mail.selection, target = f.id); close() }
                    }
                }
            }
        }
    }
}

private val MOVE_ROLES = setOf("inbox", "archive", "junk", "trash")

@Composable private fun SheetTitle(t: String) = Text(t, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp))

private fun scopeGlyph(key: String) = when (key) {
    "unified" -> Icons.Filled.Layers
    "work" -> Icons.Filled.Work
    "personal" -> Icons.Filled.Home
    "disposable" -> Icons.Filled.Timer
    "monitor" -> Icons.Filled.Visibility
    else -> Icons.Filled.Folder
}

@Composable
private fun SheetRow(text: String, dotColor: Color? = null, trailing: String? = null, problem: Boolean = false, selected: Boolean = false, category: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).background(if (selected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
            .clickable(onClick = onClick).padding(horizontal = 24.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (category != null) {
            Icon(scopeGlyph(category), null, Modifier.size(20.dp))
            Spacer(Modifier.width(10.dp))
        }
        if (dotColor != null) { Box(Modifier.size(14.dp).clip(CircleShape).background(dotColor)); Spacer(Modifier.width(16.dp)) }
        Column(Modifier.weight(1f)) {
            val parts = text.split("\n", limit = 2)
            Text(parts[0], maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (parts.size > 1) Text(parts[1], style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (problem) {
            Box(Modifier.size(10.dp).clip(CircleShape).background(ProblemRed).semantics { contentDescription = "Sync problem" })
            Spacer(Modifier.width(10.dp))
        }
        if (trailing != null) Text(trailing, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ScopeSheet(mail: MailViewModel) {
    val ov = mail.overview
    var filter by remember { mutableStateOf("") }
    val terms = filter.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    fun matches(label: String) = terms.all { label.contains(it, ignoreCase = true) }
    fun pick(scope: String) { mail.pickerOpen = false; if (scope != mail.scopeId) mail.chooseScope(scope) }
    val categories = ov?.categories.orEmpty().filter { matches(it.name) }
    val accounts = ov?.mailboxes.orEmpty().filter { it.enabled && matches("${it.name} ${it.email}") }
        .sortedBy { (it.name.ifBlank { it.email }).lowercase() }
    val unified = matches("Unified Mailbox")
    ModalBottomSheet(onDismissRequest = { mail.pickerOpen = false }) {
        Column(Modifier.padding(bottom = 24.dp).navigationBarsPadding()) {
            OutlinedTextField(
                value = filter, onValueChange = { filter = it }, singleLine = true,
                label = { Text("Search name or email") },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp),
            )
            LazyColumn(state = rememberLazyListState()) {
                if (unified) item(key = "unified") {
                    SheetRow("Unified Mailbox", category = "unified", trailing = ov?.unifiedUnread?.takeIf { it > 0 }?.let { Format.count(it) }, selected = mail.scopeId == MailQuery.UNIFIED) { pick(MailQuery.UNIFIED) }
                }
                if (categories.isNotEmpty()) item(key = "categories") { SheetHeader("Categories") }
                items(categories, key = { "category:${it.id}" }) { c ->
                    val label = if (c.key == "monitor") "${c.name}\nExcluded from Unified Mailbox view" else c.name
                    SheetRow(label, category = c.key, trailing = c.unread.takeIf { it > 0 }?.let { Format.count(it) }, selected = mail.scopeId == "category:${c.id}") { pick("category:${c.id}") }
                }
                if (accounts.isNotEmpty()) item(key = "accounts") { SheetHeader("Mailboxes") }
                items(accounts, key = { "account:${it.id}" }) { m ->
                    SheetRow("${m.name.ifBlank { m.email }}\n${m.email}", parseColor(m.color, MaterialTheme.colorScheme.primary), m.unread.takeIf { it > 0 }?.let { Format.count(it) },
                        problem = m.id in mail.problemAccounts, selected = mail.scopeId == "account:${m.id}") { pick("account:${m.id}") }
                }
                if (ov == null || (!unified && categories.isEmpty() && accounts.isEmpty())) item(key = "empty") {
                    Text(if (ov == null) "Couldn't load your mailboxes." else "No mailboxes match.", Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable private fun SheetHeader(t: String) = Text(t, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 24.dp, top = 16.dp, bottom = 4.dp))

// ---------------------------------------------------------------- the list

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun EmailList(
    mail: MailViewModel, model: ListModel, items: List<ApiEmail>, status: ListStatus,
    onRefresh: () -> Unit, onMore: () -> Unit, summary: String?, empty: String,
) {
    val state = rememberLazyListState()
    val showDot = mail.showMailboxDot
    val labelById = remember(mail.labels) { mail.labels.associateBy { it.id } }
    val loading = status == ListStatus.Loading
    LaunchedEffect(state, model) {
        snapshotFlow { (state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) to state.layoutInfo.totalItemsCount }.collectLatest { (last, count) ->
            if (count > 0 && last >= count - 8) onMore()
        }
    }
    PullToRefreshBox(isRefreshing = loading && model.loaded && items.isNotEmpty(), onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        LazyColumn(state = state, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 64.dp)) {
            // a stable first item: rows inserted below it must not scroll a list that sits at the top
            item(key = "top") { Spacer(Modifier.height(1.dp)) }
            if (summary != null) item(key = "summary") {
                Text(summary, Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(items, key = { it.id }) { e ->
                EmailRow(e, mail, showDot, labelById)
            }
            item(key = "footer") {
                when {
                    status is ListStatus.Error -> ErrorBlock(status.message, onRefresh)
                    loading && items.isEmpty() -> Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.semantics { contentDescription = "Loading" }) }
                    loading -> Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) }
                    model.loaded && items.isEmpty() -> Text(empty, Modifier.fillMaxWidth().padding(48.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    model.loaded && !model.endReached -> Text("Showing ${Format.count(items.size)} of ${Format.count(model.total)}", Modifier.fillMaxWidth().padding(16.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    else -> Spacer(Modifier.height(24.dp))
                }
            }
        }
    }
}

@Composable
private fun ErrorBlock(message: String, retry: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(message, color = MaterialTheme.colorScheme.error, textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.semantics { contentDescription = "Error: $message" })
        Spacer(Modifier.height(12.dp))
        Button(onClick = retry) { Text("Retry") }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun EmailRow(e: ApiEmail, mail: MailViewModel, showDot: Boolean, labelById: Map<Int, ApiLabel>) {
    val selecting = mail.selection.isNotEmpty()
    val selected = e.id in mail.selection
    var showSender by remember(e.id) { mutableStateOf(false) }
    val sender = e.from.firstOrNull()?.takeIf { it.email.isNotBlank() }
    if (showSender && sender != null) {
        ContactSheet(mail, e.sender, listOf(sender.email), onClose = { showSender = false }) {
            TextButton(onClick = { showSender = false; mail.saveSender(e) }) { Text("Add to My Contacts") }
        }
    }
    val right = mail.swipeRight
    val left = mail.swipeLeft
    // the state remembers its first lambda, so read the current row and settings through these
    val rowNow by rememberUpdatedState(e)
    val rightNow by rememberUpdatedState(right)
    val leftNow by rememberUpdatedState(left)
    // an action only fires when the row was dragged at least halfway across, so a light touch or flick never archives/deletes by accident
    var rowWidth by remember { mutableFloatStateOf(0f) }
    var stateRef by remember { mutableStateOf<SwipeToDismissBoxState?>(null) }
    val dismiss = rememberSwipeToDismissBoxState(
        confirmValueChange = { v ->
            val dragged = runCatching { kotlin.math.abs(stateRef?.requireOffset() ?: 0f) }.getOrDefault(0f)
            if (v == SwipeToDismissBoxValue.Settled || rowWidth <= 0f || dragged < rowWidth * SWIPE_FRACTION) return@rememberSwipeToDismissBoxState false
            val a = when (v) { SwipeToDismissBoxValue.StartToEnd -> rightNow; SwipeToDismissBoxValue.EndToStart -> leftNow; else -> SwipeAction.None }
            val bulk = a.bulkFor(rowNow)
            if (bulk != null) mail.act(bulk, setOf(rowNow.id))
            bulk != null && a.removesRow // read/star keep the row, so it springs back
        },
        positionalThreshold = { total -> total * SWIPE_FRACTION },
    )
    stateRef = dismiss
    SwipeToDismissBox(
        modifier = Modifier.onSizeChanged { rowWidth = it.width.toFloat() },
        state = dismiss,
        enableDismissFromStartToEnd = !selecting && right != SwipeAction.None,
        enableDismissFromEndToStart = !selecting && left != SwipeAction.None,
        backgroundContent = {
            val toRight = dismiss.dismissDirection == SwipeToDismissBoxValue.StartToEnd
            val a = if (toRight) right else left
            Box(
                Modifier.fillMaxSize().background(if (a == SwipeAction.Delete) ProblemRed else MaterialTheme.colorScheme.primary).padding(horizontal = 24.dp),
                contentAlignment = if (toRight) Alignment.CenterStart else Alignment.CenterEnd,
            ) {
                val icon = when (a) {
                    SwipeAction.Archive -> Icons.Filled.Archive
                    SwipeAction.Delete -> Icons.Filled.Delete
                    SwipeAction.ToggleRead -> if (e.unread) Icons.Filled.MarkEmailRead else Icons.Filled.MarkEmailUnread
                    SwipeAction.Star -> Icons.Filled.Star
                    SwipeAction.None -> Icons.Filled.Archive
                }
                Icon(icon, a.title, tint = Color.White)
            }
        },
    ) {
        val colors = MaterialTheme.colorScheme
        val muted = colors.outline
        val interactions = remember { MutableInteractionSource() }
        val hovered by interactions.collectIsHoveredAsState()
        val light = colors.background == Color.White
        val highlight = light && hovered && !selected
        val bg = when {
            selected -> if (light) Color(0xFFFDF3D6) else Color(0xFF3A3322)
            highlight -> Color(0xFFEDF2F8)
            e.unread -> if (light) Color.White else colors.surfaceContainerHigh
            light -> Color(0xFFEEF5FF)
            else -> colors.surfaceContainerLow
        }
        Row(
            Modifier.fillMaxWidth().background(bg)
                .then(if (highlight) Modifier.border(1.dp, Color(0xFF82BAF0)) else Modifier)
                .combinedClickable(
                    interactionSource = interactions, indication = LocalIndication.current,
                    onClick = { if (selecting) mail.toggle(e.id) else mail.open(e) },
                    onLongClick = { mail.startSelect(e.id) },
                )
                .padding(start = 4.dp, end = 12.dp, top = 9.dp, bottom = 9.dp)
                .semantics { contentDescription = rowDescription(e) },
        ) {
            Box(Modifier.size(7.dp, 40.dp), contentAlignment = Alignment.Center) {
                if (e.unread) Box(Modifier.size(3.dp, 30.dp).background(colors.primary, RoundedCornerShape(2.dp)))
            }
            Box(Modifier.size(48.dp).combinedClickable(
                onClickLabel = if (selecting) "Select message" else "Contact details",
                onClick = {
                    if (selecting) mail.toggle(e.id)
                    else if (sender != null) showSender = true
                    else mail.open(e)
                }, onLongClick = { mail.startSelect(e.id) },
            ), contentAlignment = Alignment.TopCenter) {
                val ring = if (showDot && e.accountColor.isNotEmpty())
                    Modifier.border(1.dp, parseColor(e.accountColor, muted).copy(alpha = 0.45f), CircleShape)
                else Modifier
                Box(ring.padding(2.dp)) { ContactAvatar(e.sender, sender?.email.orEmpty(), selected) }
            }
            Spacer(Modifier.width(5.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(e.sender, fontSize = 15.sp, lineHeight = 19.sp,
                        fontWeight = if (e.unread) FontWeight.SemiBold else FontWeight.Normal,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Spacer(Modifier.width(6.dp))
                    if (e.hasAttachment) Icon(Icons.Filled.AttachFile, "Has an attachment", Modifier.size(15.dp), tint = muted)
                    if (e.followupId != null) Icon(Icons.Filled.Schedule,
                        if (e.followupStatus == "due") "Follow-up due" else "Waiting for reply", Modifier.size(15.dp), tint = muted)
                    if (e.hasNote) Icon(Icons.Filled.Description, "Note", Modifier.size(15.dp), tint = muted)
                    Text(Format.time(e.receivedAt), modifier = Modifier.padding(start = 3.dp), maxLines = 1,
                        fontSize = 12.sp, lineHeight = 16.sp, color = colors.onSurfaceVariant)
                }
                Box(Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth().padding(end = if (selecting) 0.dp else 28.dp),
                        verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text(e.subject.ifBlank { "(no subject)" }, fontSize = 14.sp, lineHeight = 18.sp,
                            color = if (e.unread) colors.onSurface else colors.onSurfaceVariant,
                            fontWeight = if (e.unread) FontWeight.Medium else FontWeight.Normal,
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            val chips = e.labelIds.mapNotNull { labelById[it] }
                            if (chips.isNotEmpty()) {
                                MessageLabel(chips.first(), Modifier.widthIn(max = 82.dp))
                                if (chips.size > 1) Text(" +${chips.size - 1}", color = muted, fontSize = 11.sp, lineHeight = 14.sp)
                                Spacer(Modifier.width(5.dp))
                            }
                            val preview = remember(e.subject, e.preview) { inboxSnippet(e.subject, e.preview) }
                            Text(preview, maxLines = 1, overflow = TextOverflow.Ellipsis, color = muted,
                                fontSize = 13.sp, lineHeight = 17.sp, modifier = Modifier.weight(1f))
                        }
                    }
                    if (!selecting) Box(Modifier.align(Alignment.BottomEnd).size(28.dp, 36.dp)
                        .clickable(role = Role.Button) { mail.act(if (e.starred) "unstar" else "star", setOf(e.id)) },
                        contentAlignment = Alignment.CenterEnd) {
                        Icon(if (e.starred) Icons.Filled.Star else Icons.Filled.StarBorder,
                            if (e.starred) "Starred. Tap to unstar" else "Not starred. Tap to star",
                            Modifier.size(19.dp), tint = if (e.starred) colors.primary else muted.copy(alpha = 0.72f))
                    }
                }
                e.attachmentMatch?.let { match ->
                    val page = match.page?.let { " · page $it" }.orEmpty()
                    Text("Matched in ${match.filename}$page · ${match.snippet.replace("<<", "").replace(">>", "")}",
                        style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
    HorizontalDivider(thickness = androidx.compose.ui.unit.Dp.Hairline)
}

@Composable
internal fun MessageLabel(label: ApiLabel, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val color = parseColor(label.color, colors.primary)
    Text(label.name, modifier.clip(RoundedCornerShape(5.dp)).background(lerp(colors.surface, color, 0.20f))
        .padding(horizontal = 5.dp, vertical = 1.dp),
        color = lerp(colors.onSurface, color, 0.28f), fontSize = 11.sp, lineHeight = 14.sp,
        maxLines = 1, overflow = TextOverflow.Ellipsis)
}

private fun rowDescription(e: ApiEmail) =
    "${if (e.unread) "Unread. " else ""}From ${e.sender}. ${e.subject.ifBlank { "No subject" }}. ${Format.time(e.receivedAt)}.${if (e.hasAttachment) " Has an attachment." else ""}${if (e.starred) " Starred." else ""}"

@Composable
fun ContactAvatar(name: String, email: String, selected: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val tint = avatarTints[email.ifBlank { name }.lowercase().hashCode().and(0x7fffffff) % avatarTints.size]
    Box(Modifier.size(37.dp).background(if (selected) colors.primary else lerp(colors.surface, tint, 0.19f), CircleShape),
        contentAlignment = Alignment.Center) {
        if (selected) Icon(Icons.Filled.Check, "Selected", tint = colors.onPrimary)
        else Text(remember(name) { contactInitials(name) }, color = lerp(colors.onSurface, tint, 0.38f),
            fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
    }
}

private val avatarTints = listOf(Color(0xFF3970CA), Color(0xFF9961AD), Color(0xFF23877F),
    Color(0xFFB67330), Color(0xFF607A97), Color(0xFFB85C79), Color(0xFF599565))

// ---------------------------------------------------------------- search

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(mail: MailViewModel, onSheet: (Sheet) -> Unit) {
    BackHandler { if (mail.selection.isNotEmpty()) mail.clearSelection() else mail.closeSearch() }
    val focus = remember { FocusRequester() }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var contacts by remember { mutableStateOf<List<ApiContactSuggestion>>(emptyList()) }
    LaunchedEffect(Unit) { focus.requestFocus() }
    LaunchedEffect(mail.searchText) {
        val last = mail.searchText.trim().substringAfterLast(' ')
        if (mail.searched || last.length < 2 || last.contains(':')) { contacts = emptyList(); return@LaunchedEffect }
        delay(250)
        val app = ctx.applicationContext as SeamlessApp
        val r = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { app.api.suggestContacts(app.session.serverUrl, last) }
        contacts = (r as? ApiResult.Ok)?.value.orEmpty().take(5)
    }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxSize()) {
            if (mail.selection.isNotEmpty()) {
                SelectionBar(mail, onSheet)
            } else Row(Modifier.fillMaxWidth().statusBarsPadding().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = mail::closeSearch) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                androidx.compose.foundation.text.BasicTextField(
                    value = mail.searchText, onValueChange = { mail.searchText = it; if (mail.searched) mail.markEditing() },
                    singleLine = true, modifier = Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = "Search mail" },
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onBackground),
                    cursorBrush = androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { mail.runSearch() }),
                    decorationBox = { inner -> Box { if (mail.searchText.isEmpty()) Text("Search mail", color = MaterialTheme.colorScheme.onSurfaceVariant); inner() } },
                )
                if (mail.searchText.isNotEmpty()) IconButton(onClick = { mail.searchText = ""; mail.markEditing() }) { Icon(Icons.Filled.Clear, "Clear search") }
                IconButton(onClick = { mail.searchOptionsOpen = true }) { Icon(Icons.Filled.Tune, "Search options") }
            }
            HorizontalDivider()
            if (mail.searched) {
                if (mail.viewerConnected && !mail.viewingMode) {
                    TextButton(onClick = { if (mail.viewerOpen) mail.closeViewerSearch() else mail.searchViewer() }) {
                        Text(if (mail.viewerOpen) "Show local results" else "Also search Viewer")
                    }
                }
                val total = mail.results.total
                if (mail.viewerOpen) ViewerResults(mail) else EmailList(
                    mail, mail.results, mail.resultItems, mail.resultStatus,
                    onRefresh = { mail.runSearch(mail.searchText) }, onMore = mail::loadMoreResults,
                    summary = if (mail.results.loaded) Format.results(total) else null, empty = "No mail matches that search",
                )
            } else SearchSuggestions(mail, contacts)
        }
    }
    if (mail.searchOptionsOpen) SearchOptionsSheet(mail)
}

@Composable
private fun ViewerResults(mail: MailViewModel) {
    val links = LocalUriHandler.current
    val list = mail.viewerPage
    val status = mail.viewerStatus
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
        item {
            Text("Seamless Viewer", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(16.dp))
            if (status == ListStatus.Loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (status is ListStatus.Error) {
                Text(status.message, modifier = Modifier.padding(horizontal = 16.dp))
                TextButton(onClick = { mail.searchViewer(mail.viewerPosition) }) { Text("Retry Viewer search") }
            } else if (list != null) {
                Text(if (list.total == 0) "No matching Viewer messages" else "${list.total} matches · opens in your browser",
                    style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp))
            }
        }
        items(list?.items.orEmpty(), key = { it.id }) { hit ->
            val url = (LinkGuard.check(hit.href) as? LinkVerdict.Allowed)?.url
            ListItem(
                headlineContent = { Text(hit.subject.ifBlank { "(no subject)" }) },
                supportingContent = { Text("${hit.from.firstOrNull()?.let { it.name.ifBlank { it.email } }.orEmpty()} · ${Format.time(hit.receivedAt)}") },
                modifier = Modifier.clickable(enabled = url != null) {
                    if (url != null) runCatching { links.openUri(url) }
                },
            )
            HorizontalDivider()
        }
        if (list != null && list.total > 15) item {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                TextButton(onClick = { mail.searchViewer((mail.viewerPosition - 15).coerceAtLeast(0)) },
                    enabled = mail.viewerPosition > 0 && status != ListStatus.Loading) { Text("Previous") }
                TextButton(onClick = { mail.searchViewer(mail.viewerPosition + 15) },
                    enabled = mail.viewerPosition + 15 < list.total && mail.viewerPosition + 15 <= 100_000 && status != ListStatus.Loading) { Text("Next") }
            }
        }
    }
}

@Composable
private fun SearchSuggestions(mail: MailViewModel, contacts: List<ApiContactSuggestion>) {
    val typed = mail.searchText.trim()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        if (typed.isNotEmpty()) SheetRow("Search for “$typed”") { mail.runSearch() }
        contacts.forEach { c ->
            SheetRow("${c.name.ifBlank { c.email }}\n${c.email}") { mail.runSearch("from:${c.email}") }
        }
        if (typed.isEmpty() && mail.recent.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 8.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Recent searches", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                TextButton(onClick = mail::clearRecent) { Text("Clear") }
            }
            mail.recent.forEach { r -> SheetRow(r) { mail.runSearch(r) } }
        }
        SheetHeader("Try")
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("is:unread", "has:attachment", "is:starred", "newer_than:7d", "from:", "subject:").forEach { op ->
                AssistChip(onClick = { if (op.endsWith(":")) mail.searchText = (typed + " " + op).trim() else mail.runSearch((typed + " " + op).trim()) }, label = { Text(op) })
            }
        }
        if (mail.labels.isNotEmpty()) {
            SheetHeader("Labels")
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                mail.labels.take(20).forEach { l ->
                    AssistChip(onClick = { mail.runSearch("label:" + if (l.name.contains(' ')) "\"${l.name}\"" else l.name) }, label = { Text(l.name) })
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SearchOptionsSheet(mail: MailViewModel) {
    var o by remember { mutableStateOf(SearchOptions()) }
    ModalBottomSheet(onDismissRequest = { mail.searchOptionsOpen = false }) {
        Column(Modifier.verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 24.dp).padding(bottom = 24.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Search options", style = MaterialTheme.typography.titleMedium)
            OptField("From", o.from) { o = o.copy(from = it) }
            OptField("To", o.to) { o = o.copy(to = it) }
            OptField("Subject", o.subject) { o = o.copy(subject = it) }
            OptField("Has the words", o.words) { o = o.copy(words = it) }
            SearchChoice("Mailbox", o.mailbox, mail.overview?.mailboxes.orEmpty().map { it.email to it.name.ifBlank { it.email } }) {
                o = o.copy(mailbox = it)
            }
            SearchChoice("Label", o.label, mail.labels.map { it.name to it.name }) { o = o.copy(label = it) }
            SearchChoice("Attachment type", o.fileType, listOf("pdf" to "PDF", "image" to "Image", "document" to "Document",
                "spreadsheet" to "Spreadsheet", "presentation" to "Presentation", "archive" to "Compressed archive")) {
                o = o.copy(fileType = it)
            }
            OptField("Attachment filename", o.filename) { o = o.copy(filename = it) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Has attachment", Modifier.weight(1f)); Switch(o.hasAttachment, { o = o.copy(hasAttachment = it) })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = o.sizeOver, onClick = { o = o.copy(sizeOver = true) }, label = { Text("Larger than") })
                FilterChip(selected = !o.sizeOver, onClick = { o = o.copy(sizeOver = false) }, label = { Text("Smaller than") })
                OutlinedTextField(o.sizeMb, { o = o.copy(sizeMb = it) }, label = { Text("MB") }, singleLine = true, modifier = Modifier.width(96.dp),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(o.after, { o = o.copy(after = it) }, label = { Text("After (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(o.before, { o = o.copy(before = it) }, label = { Text("Before") }, singleLine = true, modifier = Modifier.weight(1f))
            }
            Button(onClick = { mail.searchOptionsOpen = false; mail.applyOptions(o) }, enabled = o.toQuery().isNotEmpty(), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Search") }
        }
    }
}

@Composable
private fun SearchChoice(label: String, value: String, options: List<Pair<String, String>>, choose: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Text("$label · ${options.firstOrNull { it.first == value }?.second ?: "Any"}", maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            (listOf("" to "Any") + options).forEach { (id, name) ->
                DropdownMenuItem(text = { Text(name) }, onClick = { choose(id); open = false })
            }
        }
    }
}

@Composable
private fun OptField(label: String, value: String, onChange: (String) -> Unit) =
    OutlinedTextField(value, onChange, label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth())

/** Fraction of the row width a swipe must cover before it counts. */
private const val SWIPE_FRACTION = 0.5f
