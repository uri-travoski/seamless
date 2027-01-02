package au.sam.seamless

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import java.time.DayOfWeek
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.temporal.TemporalAdjusters

/** A message held by the server's undo-send countdown. */
data class PendingSend(val jobId: Long, val deadline: Long, val subject: String, val cancelling: Boolean = false)

data class Snack(val message: String, val undoLabel: String? = null, val onUndo: (() -> Unit)? = null)

/** Everything the mailbox screen shows: the list, the scope/filter chips, search, selection and actions. */
class MailViewModel(
    private val api: Api,
    private val session: Session,
    private val scope: CoroutineScope,
    private val onSignedOut: () -> Unit = {},
    private val files: FileAccess = object : FileAccess { override fun describe(uri: String) = null; override fun open(uri: String) = null },
) {
    private val base get() = session.serverUrl
    private var rev by mutableIntStateOf(0)
    private fun touch() { rev++ }

    var scopeId by mutableStateOf(session.scope); private set
    var folder by mutableStateOf("u:inbox"); private set
    var quick by mutableStateOf<Quick>(Quick.All); private set
    var overview by mutableStateOf<ApiCategoryOverview?>(null); private set
    var problemAccounts by mutableStateOf<Set<Int>>(emptySet()); private set
    var views by mutableStateOf<List<ApiSavedView>>(emptyList()); private set
    var labels by mutableStateOf<List<ApiLabel>>(emptyList()); private set
    var folders by mutableStateOf<List<ApiMailbox>>(emptyList()); private set
    var allViews by mutableStateOf<List<ApiSavedView>>(emptyList()); private set
    var offers by mutableStateOf<List<ApiLabelOffer>>(emptyList()); private set
    var sidebar by mutableStateOf(Sidebar.normalise(null, null)); private set
    private var folderTitleOverride by mutableStateOf<String?>(null)
    private var userSettings: kotlinx.serialization.json.JsonObject? = null
    var alert by mutableStateOf<ApiAlert?>(null); private set
    /** A tap on an alert notification: the alert dialog opens as soon as the alert is known. */
    var alertRequest by mutableStateOf(false)
    var viewingMode by mutableStateOf(false); private set
    var selection by mutableStateOf<Set<String>>(emptySet()); private set
    var pickerOpen by mutableStateOf(false)
    var notifications by mutableStateOf(ApiNotificationSummary()); private set
    var notificationsLoading by mutableStateOf(false); private set
    var notificationsError by mutableStateOf<String?>(null); private set
    private var notificationRequest = 0

    val snacks = MutableSharedFlow<Snack>(extraBufferCapacity = 4, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    val main = ListModel { pos -> withContext(Dispatchers.IO) { api.emailPage(base, MailQuery.filter(scopeId, folder, quick), pos) } }
        .also { it.onChange = ::touch }

    // ---- search ----
    var searchOpen by mutableStateOf(false); private set
    var searchText by mutableStateOf("")
    var searchOptionsOpen by mutableStateOf(false)
    var recent by mutableStateOf(session.recentSearches); private set
    private var submitted = ""
    val results = ListModel { pos -> withContext(Dispatchers.IO) { api.emailPage(base, MailQuery.filter(scopeId, folder, Quick.All, submitted), pos) } }
        .also { it.onChange = ::touch }
    var searched by mutableStateOf(false); private set
    var viewerConnected by mutableStateOf(false); private set
    var viewerOpen by mutableStateOf(false); private set
    var viewerPage by mutableStateOf<ViewerSearchPage?>(null); private set
    var viewerPosition by mutableIntStateOf(0); private set
    var viewerStatus by mutableStateOf<ListStatus>(ListStatus.Idle); private set
    private var viewerGeneration = 0

    // reading these re-reads whenever a list changed
    val mainItems: List<ApiEmail> get() { rev; return main.items }
    val resultItems: List<ApiEmail> get() { rev; return results.items }
    val mainStatus: ListStatus get() { rev; return main.status }
    val resultStatus: ListStatus get() { rev; return results.status }
    val refreshing: Boolean get() = mainStatus == ListStatus.Loading && main.loaded

    val scopeTitle: String get() = MailQuery.scopeTitle(scopeId, overview)
    val showMailboxDot: Boolean get() = MailQuery.showsMailboxDot(scopeId, overview)
    val folderTitle: String get() = folderTitleOverride ?: folders.firstOrNull { it.id == folder }?.name ?: "Inbox"
    val swipeRight: SwipeAction get() = SwipeAction.of(session.swipeRight, SwipeAction.Archive)
    val swipeLeft: SwipeAction get() = SwipeAction.of(session.swipeLeft, SwipeAction.Delete)
    val bannerOffer: ApiLabelOffer? get() = offers.firstOrNull { it.showBanner(System.currentTimeMillis()) }

    fun start() {
        scope.launch { main.reload(keep = false); checkSignedOut(main) }
        loadSide()
        loadNotifications()
    }

    /** The screen owns this coroutine, so the socket closes when the app goes into the background. */
    suspend fun liveUpdates() {
        suspend fun update() {
            if (main.loaded && folder == "u:inbox") {
                main.reload()
                checkSignedOut(main)
            }
            val ov = withContext(Dispatchers.IO) { api.categories(base) }
            (ov as? ApiResult.Ok)?.let { overview = it.value }
            loadNotifications()
        }
        while (currentCoroutineContext().isActive) {
            api.mailChanges(base).collect {
                delay(300)
                update()
            }
            delay(20_000)
            update()
        }
    }

    /** Overview, banners and the label/view lists – small calls, failures are quietly ignored (the list shows its own error). */
    fun loadSide() {
        scope.launch {
            val (ov, acc, al, mode, lab, vw, mb, off, set) = withContext(Dispatchers.IO) {
                Side(api.categories(base), api.accounts(base), api.alerts(base), api.mode(base), api.labels(base), api.views(base), api.mailboxes(base, MailQuery.UNIFIED),
                    api.sharedLabelOffers(base), api.userSettings(base))
            }
            (off as? ApiResult.Ok)?.let { offers = it.value }
            (set as? ApiResult.Ok)?.let { userSettings = it.value; sidebar = Sidebar.fromSettings(it.value) }
            (vw as? ApiResult.Ok)?.let { allViews = it.value }
            (ov as? ApiResult.Ok)?.let { o -> session.accountNames = o.value.mailboxes.associate { it.id to it.name.ifBlank { it.email } } }
            (ov as? ApiResult.Ok)?.let { overview = it.value; if (!scopeStillExists()) chooseScope(MailQuery.UNIFIED) }
            (acc as? ApiResult.Ok)?.let { a -> problemAccounts = a.value.filter { it.hasProblem }.map { it.id }.toSet() }
            (al as? ApiResult.Ok)?.let { a -> alert = a.value.items.firstOrNull { it.state == "open" } }
            if (alertRequest && alert == null && al is ApiResult.Ok) { alertRequest = false; snacks.tryEmit(Snack("That problem has already been fixed.")) }
            (mode as? ApiResult.Ok)?.let { viewingMode = it.value.mode == "viewing" }
            (lab as? ApiResult.Ok)?.let { labels = it.value }
            (vw as? ApiResult.Ok)?.let { views = it.value.filter { v -> v.pinned } }
            (mb as? ApiResult.Ok)?.let { f -> folders = f.value.filter { it.id.startsWith("u:") } }
        }
    }

    private data class Side(
        val ov: ApiResult<ApiCategoryOverview>, val acc: ApiResult<List<ApiAccountStatus>>, val al: ApiResult<AlertSummary>,
        val mode: ApiResult<ModeResponse>, val lab: ApiResult<List<ApiLabel>>, val vw: ApiResult<List<ApiSavedView>>, val mb: ApiResult<List<ApiMailbox>>,
        val off: ApiResult<List<ApiLabelOffer>>, val set: ApiResult<kotlinx.serialization.json.JsonObject>,
    )

    /** A remembered scope can vanish (mailbox deleted on the server): fall back to All mailboxes. */
    private fun scopeStillExists(): Boolean {
        val ov = overview ?: return true
        MailQuery.accountOf(scopeId)?.let { id -> return ov.mailboxes.any { it.id == id } }
        MailQuery.categoryOf(scopeId)?.let { id -> return ov.categories.any { it.id == id } }
        return true
    }

    private fun checkSignedOut(l: ListModel) { if (l.signedOut) onSignedOut() }

    fun refreshMailList() {
        scope.launch { main.reload(); checkSignedOut(main) }
        if (searchOpen && searched) scope.launch { results.reload(); checkSignedOut(results) }
    }

    fun refresh() { refreshMailList(); loadSide(); loadNotifications() }
    fun retry() = refresh()
    fun loadMore() { scope.launch { main.loadMore() } }

    fun chooseScope(s: String) {
        scopeId = s; session.scope = s; clearSelection()
        scope.launch { main.reload(keep = false) }
        loadSide()
    }

    fun chooseFolder(id: String, title: String? = null) {
        folder = id; folderTitleOverride = title; quick = Quick.All; clearSelection()
        scope.launch { main.reload(keep = false) }
    }

    /** A label from the drawer: its mail, in any folder but Trash/Spam as the server decides. */
    fun chooseLabel(l: ApiLabel) = chooseFolder("q:" + LabelTree.query(l), l.name)

    /** A smart view from the drawer: shows the view's results from the Inbox chips row. */
    fun chooseView(v: ApiSavedView) {
        folder = "u:inbox"; folderTitleOverride = null; clearSelection()
        quick = Quick.View(v.id, v.name, v.query)
        scope.launch { main.reload(keep = false) }
    }

    fun chooseQuick(q: Quick) {
        quick = if (quick == q && q != Quick.All) Quick.All else q
        clearSelection()
        scope.launch { main.reload(keep = false) }
    }

    // ---- search flow ----
    fun saveSender(message: ApiEmail) {
        val sender = message.from.firstOrNull() ?: return
        scope.launch {
            val result = withContext(Dispatchers.IO) { api.addSender(base, sender, message.accountId) }
            val text = when (result) {
                is ApiResult.Ok -> "Saved to My Contacts"
                is ApiResult.Network -> result.message
                is ApiResult.Failed -> result.message
                ApiResult.Unauthorized -> return@launch onSignedOut()
            }
            snacks.emit(Snack(text))
        }
    }

    fun openSearch() {
        searchOpen = true; searchText = ""; searched = false; recent = session.recentSearches
        viewerConnected = false
        if (!viewingMode) scope.launch {
            val config = withContext(Dispatchers.IO) { api.viewerSearchConfig(base) }
            if (searchOpen && config is ApiResult.Ok) viewerConnected = config.value.available && config.value.connected
        }
    }

    fun closeSearch() { searchOpen = false; markEditing() }

    fun runSearch(q: String = searchText) {
        val t = q.trim()
        if (t.isEmpty()) return
        closeViewerSearch()
        searchText = t; submitted = t; searched = true
        session.addRecentSearch(t); recent = session.recentSearches
        scope.launch { results.reload(keep = false); checkSignedOut(results) }
    }

    fun markEditing() { searched = false; closeViewerSearch() }

    fun closeViewerSearch() {
        viewerGeneration++
        viewerOpen = false; viewerPage = null; viewerPosition = 0; viewerStatus = ListStatus.Idle
    }

    fun searchViewer(position: Int = 0) {
        if (!viewerConnected || !searched || viewerStatus == ListStatus.Loading || viewingMode) return
        val generation = ++viewerGeneration
        val query = submitted
        viewerOpen = true; viewerStatus = ListStatus.Loading
        scope.launch {
            val response = withContext(Dispatchers.IO) { api.viewerSearch(base, query, position) }
            if (generation != viewerGeneration) return@launch
            when (response) {
                is ApiResult.Ok -> {
                    viewerPage = response.value; viewerPosition = position; viewerStatus = ListStatus.Idle
                }
                is ApiResult.Failed -> viewerStatus = ListStatus.Error(response.message)
                is ApiResult.Network -> viewerStatus = ListStatus.Error(response.message)
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }
    fun loadMoreResults() { scope.launch { results.loadMore() } }
    fun clearRecent() { session.recentSearches = emptyList(); recent = emptyList() }
    fun applyOptions(o: SearchOptions) { val q = o.toQuery(); if (q.isNotEmpty()) runSearch(q) }

    // ---- conversation (T9.5) ----
    var conversation by mutableStateOf<ConversationViewModel?>(null); private set

    fun open(e: ApiEmail) {
        if (e.mailboxRole == "drafts" || e.keywords["\$draft"] == true) { compose(ComposeRequest.Draft(e)); return }
        val mine = (overview?.mailboxes?.map { it.email.lowercase() }.orEmpty() + listOf(session.email.lowercase())).toSet()
        acknowledgeMessageNotifications(e.id)
        conversation = ConversationViewModel(api, session, this, scope, e, close = { conversation = null }, myEmails = { mine }).also { it.start() }
    }

    fun loadNotifications() {
        val request = ++notificationRequest
        notificationsLoading = true
        notificationsError = null
        scope.launch {
            val result = withContext(Dispatchers.IO) { api.notifications(base) }
            if (request != notificationRequest) return@launch
            when (result) {
                is ApiResult.Ok -> notifications = result.value
                is ApiResult.Failed -> notificationsError = result.message
                is ApiResult.Network -> notificationsError = result.message
                ApiResult.Unauthorized -> onSignedOut()
            }
            notificationsLoading = false
        }
    }

    fun markNotificationsRead(id: Long? = null) {
        scope.launch {
            when (val result = withContext(Dispatchers.IO) { api.markNotificationsRead(base, id) }) {
                is ApiResult.Ok -> loadNotifications()
                is ApiResult.Failed -> snacks.tryEmit(Snack(result.message))
                is ApiResult.Network -> snacks.tryEmit(Snack(result.message))
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    fun acknowledgeMessageNotifications(id: String) {
        scope.launch {
            val result = withContext(Dispatchers.IO) { api.acknowledgeMessageNotifications(base, id) }
            if (result is ApiResult.Ok && result.value) loadNotifications()
        }
    }

    // ---- notification taps (T9.7) ----
    fun openTarget(t: OpenTarget, onMessageFound: () -> Unit = {}) {
        when (t) {
            is OpenTarget.Alert -> { alertRequest = true; loadSide() }
            is OpenTarget.Message, is OpenTarget.Reply -> {
                val id = if (t is OpenTarget.Message) t.id else (t as OpenTarget.Reply).id
                scope.launch {
                    val r = withContext(Dispatchers.IO) { api.emailsByIds(base, listOf(Push.emailId(id))) }
                    val e = (r as? ApiResult.Ok)?.value?.firstOrNull()
                    when {
                        e != null -> {
                            onMessageFound()
                            if (t is OpenTarget.Reply) compose("reply", e) else open(e)
                        }
                        r is ApiResult.Ok -> snacks.tryEmit(Snack("That message is no longer here."))
                        r is ApiResult.Network -> snacks.tryEmit(Snack(r.message))
                        r is ApiResult.Failed -> snacks.tryEmit(Snack(r.message))
                        else -> {}
                    }
                }
            }
        }
    }

    // ---- compose (T9.6) ----
    var composer by mutableStateOf<ComposeViewModel?>(null); private set
    var pendingSends by mutableStateOf<List<PendingSend>>(emptyList()); private set
    private val cancelledDrafts = ArrayDeque<ComposeRequest.Restore>()

    /** Opens the compose screen. Viewing mode keeps it shut (the server would refuse the send anyway). */
    fun compose(request: ComposeRequest) {
        if (viewingMode) { snacks.tryEmit(Snack("Viewing mode: this server is not sending mail, so you can't write a message.")); return }
        if (composer != null) { snacks.tryEmit(Snack("Finish or close the message you're writing first.")); return }
        composer = ComposeViewModel(api, session, scope, request, MailQuery.accountOf(scopeId), viewingMode, files,
            onSent = { result, payload, subject ->
                val recipients = payload["to"]?.jsonArray
                val first = recipients?.firstOrNull()?.jsonObject?.get("email")?.jsonPrimitive?.content.orEmpty()
                val recipient = if ((recipients?.size ?: 0) > 1) "$first +${recipients!!.size - 1}" else first
                sentOne(result, listOf(recipient, subject, payload["fromEmail"]?.jsonPrimitive?.content.orEmpty()).filter { it.isNotBlank() }.joinToString(" · "))
            }, onScheduled = ::scheduledOne, onClose = {
                composer = null
                cancelledDrafts.removeFirstOrNull()?.let(::compose)
            }, onSignedOut = onSignedOut).also { it.start() }
    }

    /** Reply / reply-all / forward from the conversation. */
    fun compose(kind: String, e: ApiEmail) = compose(ComposeRequest.Reply(kind, e))

    fun composeNew() = compose(ComposeRequest.New())

    private fun sentOne(r: SendResult, subject: String) {
        val job = r.jobId
        if (!r.queued || job == null) { snacks.tryEmit(Snack("Message sent.")); refresh(); return }
        val left = (r.remainingMs ?: r.releaseAt?.minus(System.currentTimeMillis()) ?: 10_000L).coerceIn(0, 60_000)
        pendingSends = pendingSends + PendingSend(job, SystemClock.elapsedRealtime() + left, subject)
        scope.launch {
            delay(left + 500)
            if (pendingSends.any { it.jobId == job }) {
                pendingSends = pendingSends.filterNot { it.jobId == job }
                refresh()
            }
        }
    }

    private fun scheduledOne(at: Long) {
        val f = java.time.format.DateTimeFormatter.ofPattern("EEE d MMM, h:mm a", java.util.Locale.getDefault())
        snacks.tryEmit(Snack("Scheduled for " + java.time.Instant.ofEpochMilli(at).atZone(java.time.ZoneId.systemDefault()).format(f) + "."))
        refresh()
    }

    fun cancelPendingSend(jobId: Long, onCancelled: () -> Unit) {
        val pending = pendingSends.firstOrNull { it.jobId == jobId } ?: return
        if (pending.cancelling || SystemClock.elapsedRealtime() >= pending.deadline) return
        pendingSends = pendingSends.map { if (it.jobId == jobId) it.copy(cancelling = true) else it }
        scope.launch {
            when (val result = withContext(Dispatchers.IO) { api.undoSend(base, jobId) }) {
                is ApiResult.Ok -> {
                    pendingSends = pendingSends.filterNot { it.jobId == jobId }
                    onCancelled()
                    val draft = ComposeRequest.Restore(result.value)
                    if (composer == null) compose(draft)
                    else {
                        cancelledDrafts.addLast(draft)
                        snacks.tryEmit(Snack("Send cancelled. The message will reopen when you close this editor."))
                    }
                }
                is ApiResult.Failed -> {
                    if (result.status == 409) pendingSends = pendingSends.filterNot { it.jobId == jobId }
                    snacks.tryEmit(Snack(result.message))
                }
                is ApiResult.Network -> snacks.tryEmit(Snack("Could not cancel sending the message. " + result.message))
                ApiResult.Unauthorized -> onSignedOut()
            }
            pendingSends = pendingSends.map { if (it.jobId == jobId) it.copy(cancelling = false) else it }
        }
    }

    // ---- labels (T9.4): same API as the web app ----
    /** Create (id == null) or change a label. `done` gets null on success or a sentence to show. */
    fun saveLabel(id: Int?, name: String, color: String, parentId: Int?, done: (String?) -> Unit) {
        LabelTree.validate(name, labels, id)?.let { done(it); return }
        scope.launch {
            val r = withContext(Dispatchers.IO) {
                if (id == null) api.createLabel(base, name, color, parentId).map { } else api.updateLabel(base, id, name, color, parentId)
            }
            when (r) {
                is ApiResult.Ok -> { loadSide(); done(null) }
                is ApiResult.Failed -> done(r.message)
                is ApiResult.Network -> done(r.message)
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    fun removeLabel(l: ApiLabel) {
        scope.launch {
            when (val r = withContext(Dispatchers.IO) { api.deleteLabel(base, l.id) }) {
                is ApiResult.Ok -> {
                    snacks.tryEmit(Snack("Label \"${l.name}\" deleted"))
                    if (folder.startsWith("q:label:") && folderTitleOverride == l.name) chooseFolder("u:inbox")
                    loadSide()
                }
                is ApiResult.Failed -> snacks.tryEmit(Snack(r.message))
                is ApiResult.Network -> snacks.tryEmit(Snack(r.message))
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    /** accept | reject | later for a shared-labels offer. */
    fun answerOffer(o: ApiLabelOffer, action: String) {
        // hide the banner at once; the server's answer decides what comes back
        offers = offers.map { if (it.accountId == o.accountId) it.copy(status = if (action == "accept") "accepted" else if (action == "reject") "rejected" else it.status, hideBannerUntil = if (action == "later") Long.MAX_VALUE else it.hideBannerUntil) else it }
        scope.launch {
            when (val r = withContext(Dispatchers.IO) { api.respondSharedLabels(base, o.accountId, action) }) {
                is ApiResult.Ok -> {
                    if (action == "accept") snacks.tryEmit(Snack("Added ${o.count} shared label${if (o.count == 1) "" else "s"} from ${o.ownerName}"))
                    loadSide()
                }
                is ApiResult.Failed -> { snacks.tryEmit(Snack(r.message)); loadSide() }
                is ApiResult.Network -> { snacks.tryEmit(Snack(r.message)); loadSide() }
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    // ---- selection ----
    fun toggle(id: String) { selection = if (id in selection) selection - id else selection + id }
    fun startSelect(id: String) { selection = selection + id }
    fun clearSelection() { selection = emptySet() }
    fun selectAll(l: ListModel = if (searchOpen) results else main) { selection = l.items.map { it.id }.toSet() }

    // ---- actions ----
    private fun current() = if (searchOpen && searched) results else main

    fun act(action: String, ids: Set<String>, value: Long? = null, target: String? = null) {
        if (ids.isEmpty()) return
        if (viewingMode && action in setOf("archive", "delete", "spam", "move", "snooze")) {
            snacks.tryEmit(Snack("Viewer protects archived messages from moves and deletion."))
            return
        }
        val list = current()
        val removed = list.items.filter { it.id in ids }
        val removes = action in REMOVING && !(action == "archive" && folder == "u:archive")
        val inListHidden = removes
        if (inListHidden) list.remove(ids)
        else when (action) {
            "read" -> list.patch(ids) { it.copy(keywords = it.keywords + ("\$seen" to true)) }
            "unread" -> list.patch(ids) { it.copy(keywords = it.keywords - "\$seen") }
            "star" -> list.patch(ids) { it.copy(keywords = it.keywords + ("\$flagged" to true)) }
            "unstar" -> list.patch(ids) { it.copy(keywords = it.keywords - "\$flagged") }
        }
        clearSelection()
        scope.launch {
            val r = withContext(Dispatchers.IO) { api.bulk(base, ids.toList(), action, value?.let { JsonPrimitive(it) } ?: target?.let { JsonPrimitive(it) }) }
            when (r) {
                is ApiResult.Ok -> {
                    if (action == "read") loadNotifications()
                    val token = r.value.undoToken?.takeIf { r.value.undoable }
                    val msg = confirmation(action, ids.size)
                    if (msg != null) snacks.tryEmit(Snack(msg, if (token != null) "Undo" else null) { undo(token!!) })
                    if (action in setOf("label", "unlabel", "move")) refresh()
                }
                is ApiResult.Failed -> { rollback(list, removed, inListHidden); snacks.tryEmit(Snack(r.message)) }
                is ApiResult.Network -> { rollback(list, removed, inListHidden); snacks.tryEmit(Snack(r.message)) }
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    private fun rollback(list: ListModel, removed: List<ApiEmail>, wasRemoved: Boolean) {
        if (wasRemoved) list.restore(removed) else refresh()
    }

    private fun undo(token: String) {
        scope.launch {
            val r = withContext(Dispatchers.IO) { api.undo(base, token) }
            if (r is ApiResult.Ok) { refresh(); if (searched) results.reload() } else snacks.tryEmit(Snack("Couldn't undo that."))
        }
    }

    fun snoozeUntil(preset: SnoozePreset, now: ZonedDateTime = ZonedDateTime.now()): Long = preset.at(now).toInstant().toEpochMilli()

    companion object {
        val REMOVING = setOf("archive", "delete", "spam", "move", "snooze")
        fun confirmation(action: String, n: Int): String? {
            val things = if (n == 1) "Conversation" else "$n conversations"
            return when (action) {
                "archive" -> "$things archived"
                "delete" -> "$things moved to Trash"
                "spam" -> "$things reported as spam"
                "snooze" -> "$things snoozed"
                "move" -> "$things moved"
                "label" -> "Label applied"
                "unlabel" -> "Label removed"
                "read" -> "Marked as read"
                "unread" -> "Marked as unread"
                else -> null
            }
        }
    }
}

enum class SnoozePreset(val title: String) {
    LaterToday("Later today") { override fun at(n: ZonedDateTime) = n.plusHours(3).withMinute(0).withSecond(0).withNano(0) },
    Tomorrow("Tomorrow morning") { override fun at(n: ZonedDateTime) = n.plusDays(1).withHour(8).withMinute(0).withSecond(0).withNano(0) },
    NextWeek("Next Monday") { override fun at(n: ZonedDateTime) = n.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).withHour(8).withMinute(0).withSecond(0).withNano(0) };
    abstract fun at(n: ZonedDateTime): ZonedDateTime
    fun displayTitle(): String = "$title · " + at(ZonedDateTime.now()).format(
        java.time.format.DateTimeFormatter.ofPattern("EEE d MMM, h:mm a z", java.util.Locale.getDefault())
    )
}
