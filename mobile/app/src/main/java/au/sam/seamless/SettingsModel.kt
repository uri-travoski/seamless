package au.sam.seamless

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

val UNDO_CHOICES = listOf(0, 5, 10, 20, 30, 45, 60)

fun undoLabel(s: Int) = if (s == 0) "Off (send at once)" else "$s seconds"

/** State behind Settings: choices kept on this phone (via [Session]) and the few that live on the server. */
class SettingsModel(
    private val api: Api,
    private val session: Session,
    private val scope: CoroutineScope,
    private val onSignedOut: () -> Unit,
    private val onMessage: (String) -> Unit,
    private val onTheme: (String) -> Unit,
    private val onTextSize: (Int) -> Unit = {},
    private val onPushPrefs: () -> Unit = {},
) {
    private val base get() = session.serverUrl

    var authenticator by mutableStateOf<AuthenticatorFlow?>(null); private set
    fun openAuthenticator() { authenticator = AuthenticatorFlow(api, base, scope).also { it.load() } }
    fun closeAuthenticator() { authenticator = null }

    var theme by mutableStateOf(session.theme); private set
    var textDelta by mutableStateOf(session.textDelta); private set
    var swipeRight by mutableStateOf(SwipeAction.of(session.swipeRight, SwipeAction.Archive)); private set
    var swipeLeft by mutableStateOf(SwipeAction.of(session.swipeLeft, SwipeAction.Delete)); private set
    var conversationView by mutableStateOf(session.conversationView); private set
    var notifyMail by mutableStateOf(session.notifyMail); private set
    var notifyAlerts by mutableStateOf(session.notifyAlerts); private set
    var hideContent by mutableStateOf(session.hideContent); private set
    var defaultFrom by mutableStateOf(session.defaultFrom); private set

    var undoSeconds by mutableStateOf<Int?>(null); private set
    var savingSendDelay by mutableStateOf(false); private set
    var notificationAccounts by mutableStateOf<List<MobileNotificationAccount>?>(null); private set
    var accountSaveError by mutableStateOf<String?>(null); private set
    var accountError by mutableStateOf<String?>(null); private set
    var pendingAccounts by mutableStateOf<Set<Int>>(emptySet()); private set
    var identities by mutableStateOf<List<ApiIdentity>>(emptyList()); private set
    var serverVersion by mutableStateOf(""); private set
    var loadError by mutableStateOf<String?>(null); private set
    var loading by mutableStateOf(false); private set

    fun load() {
        loading = true; loadError = null
        scope.launch {
            val (s, i) = withContext(Dispatchers.IO) { api.serverSettings(base) to api.identities(base) }
            loading = false
            (withContext(Dispatchers.IO) { api.mobileConfig(base) } as? ApiResult.Ok)?.let { serverVersion = it.value.serverVersion }
            (s as? ApiResult.Ok)?.let { undoSeconds = it.value.undoSendSeconds }
            (i as? ApiResult.Ok)?.let { identities = it.value.filter { id -> id.email.isNotBlank() } }
            if (s is ApiResult.Unauthorized) { onSignedOut(); return@launch }
            loadError = when (s) { is ApiResult.Network -> s.message; is ApiResult.Failed -> s.message; else -> null }
        }
    }

    var checking by mutableStateOf(false); private set
    var lastSync by mutableStateOf(session.lastSyncAt); private set

    /** "Check now": the same check the 15-minute background sync does, run on demand (even when push works). */
    fun checkNow(post: (PushPayload) -> Unit) {
        if (checking) return
        checking = true
        scope.launch {
            val r = withContext(Dispatchers.IO) { SyncRunner.run(api, session, post, force = true) }
            checking = false; lastSync = session.lastSyncAt
            when {
                r.signedOut -> onSignedOut()
                r.error != null -> onMessage(r.error)
                r.newMail + r.newAlerts == 0 -> onMessage("Nothing new.")
                else -> onMessage(listOfNotNull(r.newMail.takeIf { it > 0 }?.let { "$it new message${if (it == 1) "" else "s"}" }, r.newAlerts.takeIf { it > 0 }?.let { "$it alert${if (it == 1) "" else "s"}" }).joinToString(" and ") + ".")
            }
        }
    }

    /** Bigger/smaller text, 1 step (about 1 px) at a time. */
    fun changeTextSize(step: Int) { setTextSize(textDelta + step) }
    fun setTextSize(v: Int) { val n = v.coerceIn(TEXT_DELTA_MIN, TEXT_DELTA_MAX); textDelta = n; session.textDelta = n; onTextSize(n) }

    // ---- check for a new version on GitHub (sideloaded builds only) ----
    var update by mutableStateOf<UpdateResult?>(null); private set
    var checkingUpdate by mutableStateOf(false); private set
    fun checkForUpdate() {
        if (checkingUpdate) return
        checkingUpdate = true; update = null
        scope.launch {
            update = withContext(Dispatchers.IO) { UpdateChecker.check(BuildConfig.VERSION_NAME) }
            checkingUpdate = false
        }
    }

    fun chooseTheme(t: ThemeChoice) { theme = t.key; session.theme = t.key; onTheme(t.key) }
    fun chooseSwipeRight(a: SwipeAction) { swipeRight = a; session.swipeRight = a.key }
    fun chooseSwipeLeft(a: SwipeAction) { swipeLeft = a; session.swipeLeft = a.key }
    fun updateConversationView(v: Boolean) { conversationView = v; session.conversationView = v }
    fun updateNotifyMail(v: Boolean) { notifyMail = v; session.notifyMail = v; onPushPrefs() }
    fun updateNotifyAlerts(v: Boolean) { notifyAlerts = v; session.notifyAlerts = v; onPushPrefs() }
    fun updateHideContent(v: Boolean) { hideContent = v; session.hideContent = v; onPushPrefs() }
    fun chooseDefaultFrom(email: String) { defaultFrom = email; session.defaultFrom = email }

    fun chooseUndo(seconds: Int) {
        if (savingSendDelay) return
        savingSendDelay = true
        scope.launch {
            try {
                when (val r = withContext(Dispatchers.IO) { api.saveUndoSeconds(base, seconds) }) {
                    is ApiResult.Ok -> undoSeconds = seconds
                    is ApiResult.Failed -> onMessage(r.message)
                    is ApiResult.Network -> onMessage(r.message)
                    ApiResult.Unauthorized -> onSignedOut()
                }
            } finally { savingSendDelay = false }
        }
    }

    fun loadNotificationAccounts() {
        accountError = null
        accountSaveError = null
        scope.launch {
            when (val result = withContext(Dispatchers.IO) { api.mobileNotificationAccounts(base) }) {
                is ApiResult.Ok -> notificationAccounts = result.value.accounts
                is ApiResult.Failed -> accountError = if (result.status == 404) "Update the Seamless server to choose notification accounts." else result.message
                is ApiResult.Network -> accountError = result.message
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }

    fun setMobileNotificationAccount(accountId: Int, enabled: Boolean) {
        if (accountId in pendingAccounts) return
        accountSaveError = null
        pendingAccounts = pendingAccounts + accountId
        scope.launch {
            val result = withContext(Dispatchers.IO) { api.saveMobileNotificationAccount(base, accountId, enabled) }
            pendingAccounts = pendingAccounts - accountId
            when (result) {
                is ApiResult.Ok -> notificationAccounts = notificationAccounts?.map { if (it.id == accountId) result.value else it }
                is ApiResult.Failed -> accountSaveError = result.message
                is ApiResult.Network -> accountSaveError = result.message
                ApiResult.Unauthorized -> onSignedOut()
            }
        }
    }
}

/** Text of the "Open-source licences" dialog in About. */
const val LICENCES_TEXT = """This app is built from open-source software, used under their licences:

• Kotlin, kotlinx.coroutines, kotlinx.serialization — Apache License 2.0 (JetBrains)
• AndroidX, Jetpack Compose, Material 3, Security Crypto — Apache License 2.0 (Google)
• OkHttp — Apache License 2.0 (Square)
• Material icons — Apache License 2.0 (Google)

Seamless itself is licensed by its author; ask your administrator for the licence text of your server."""
