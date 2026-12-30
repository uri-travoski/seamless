package au.sam.seamless

import kotlinx.serialization.json.*
import kotlinx.serialization.encodeToString
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import java.io.IOException
import okio.source
import java.util.concurrent.TimeUnit

/** Outcome of a call, with every failure already turned into words for the screen. */
sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    /** The server answered with an error (`message` is the server's own sentence when it sent one). */
    data class Failed(val status: Int, val message: String) : ApiResult<Nothing>
    /** Not signed in (any call except the login calls) – the app must go back to the login screen. */
    data object Unauthorized : ApiResult<Nothing>
    /** No connection, timeout, TLS problem, or an answer that isn't Seamless. */
    data class Network(val message: String) : ApiResult<Nothing>
}

/** Refuses plain http to anything but a private address, even if a redirect tries to send us there. */
class PrivateHttpInterceptor(private val allowEmulatorHost: Boolean) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val u = chain.request().url
        if (u.scheme == "http" && !ServerUrl.isPrivateHost(u.host, allowEmulatorHost)) {
            throw IOException("Plain http is only allowed on your home network.")
        }
        return chain.proceed(chain.request())
    }
}

const val PAGE_SIZE = 50

fun <T, R> ApiResult<T>.map(f: (T) -> R): ApiResult<R> = when (this) {
    is ApiResult.Ok -> ApiResult.Ok(f(value))
    is ApiResult.Failed -> this
    is ApiResult.Network -> this
    ApiResult.Unauthorized -> ApiResult.Unauthorized
}

class Api(
    val jar: PersistentCookieJar,
    private val appVersion: String,
    private val deviceName: String,
    allowEmulatorHost: Boolean = false,
    /** Called once when a signed-in session is refused (revoked / expired). */
    var onUnauthorized: () -> Unit = {},
    base: OkHttpClient = OkHttpClient(),
) {
    val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    private val jsonType = "application/json".toMediaType()

    val client: OkHttpClient = base.newBuilder()
        .cookieJar(jar)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .addInterceptor(PrivateHttpInterceptor(allowEmulatorHost))
        .build()

    /** Plain GET /api/me on an address the user has not signed in to yet: shows the server name and version. */
    fun serverInfo(baseUrl: String): ApiResult<MeResponse> = call(baseUrl, "/api/me", null, isLogin = true) { json.decodeFromString<MeResponse>(it) }
        .let { r ->
            if (r is ApiResult.Ok && r.value.server == null) ApiResult.Failed(0, "That address answered, but it doesn't look like a Seamless server.") else r
        }

    fun me(baseUrl: String): ApiResult<MeResponse> = call(baseUrl, "/api/me", null) { json.decodeFromString<MeResponse>(it) }

    fun login(baseUrl: String, email: String, password: String): ApiResult<LoginResponse> =
        call(baseUrl, "/api/login", json.encodeToString(LoginRequest(email.trim(), password)), isLogin = true) { json.decodeFromString<LoginResponse>(it) }

    fun loginMfa(baseUrl: String, token: String, code: String): ApiResult<LoginResponse> =
        call(baseUrl, "/api/login/mfa", json.encodeToString(MfaRequest(token, code.trim())), isLogin = true) { json.decodeFromString<LoginResponse>(it) }

    fun securityStatus(baseUrl: String) = getJson(baseUrl, "/api/security") { json.decodeFromString<SecurityStatus>(it) }

    fun startAuthenticator(baseUrl: String) = call(baseUrl, "/api/security/totp/start", "{}") {
        json.decodeFromString<AuthenticatorSetup>(it)
    }

    fun confirmAuthenticator(baseUrl: String, code: String) =
        call(baseUrl, "/api/security/totp/confirm", buildJsonObject { put("code", code) }.toString()) {
            json.decodeFromString<RecoveryCodes>(it)
        }

    fun logout(baseUrl: String): ApiResult<Unit> = call(baseUrl, "/api/logout", "{}", isLogin = true) { }

    fun mobileConfig(baseUrl: String): ApiResult<MobileConfig> = call(baseUrl, "/api/mobile/config", null) { json.decodeFromString<MobileConfig>(it) }

    // ---- push (T9.7) ----
    fun registerDevice(baseUrl: String, token: String, notifyMail: Boolean, notifyAlerts: Boolean, hideContent: Boolean): ApiResult<Boolean> {
        val body = buildJsonObject {
            put("fcmToken", token); put("deviceName", deviceName); put("appVersion", appVersion)
            put("notifyMail", notifyMail); put("notifyAlerts", notifyAlerts); put("hideContent", hideContent)
        }.toString()
        return call(baseUrl, "/api/mobile/device", body) { json.parseToJsonElement(it).jsonObject["pushEnabled"]?.jsonPrimitive?.booleanOrNull ?: false }
    }

    /** Forget this phone on the server (logout). With no token it drops every device of this session. */
    fun unregisterDevice(baseUrl: String, token: String): ApiResult<Unit> =
        call(baseUrl, "/api/mobile/device" + if (token.isNotEmpty()) "?fcmToken=" + java.net.URLEncoder.encode(token, "UTF-8") else "", null, method = "DELETE") { }

    // ---- mailbox (T9.3) ----

    private fun <T> getJson(baseUrl: String, path: String, parse: (String) -> T) = call(baseUrl, path, null, parse = parse)

    private fun jmapMethod(name: String, args: JsonObject, tag: String) =
        JsonArray(listOf(JsonPrimitive(name), args, JsonPrimitive(tag)))

    private fun <T> jmap(baseUrl: String, methods: List<JsonArray>, parse: (JsonArray) -> T): ApiResult<T> {
        val body = buildJsonObject {
            put("using", JsonArray(listOf(JsonPrimitive("urn:ietf:params:jmap:core"), JsonPrimitive("urn:ietf:params:jmap:mail"))))
            put("methodCalls", JsonArray(methods))
        }.toString()
        return call(baseUrl, "/jmap/api", body) { text ->
            parse(json.parseToJsonElement(text).jsonObject["methodResponses"]!!.jsonArray)
        }
    }

    private fun jmapRaw(baseUrl: String, name: String, args: JsonObject): ApiResult<JsonObject> =
        jmap(baseUrl, listOf(jmapMethod(name, args, "a"))) { responses ->
            val first = responses.first().jsonArray
            if (first[0].jsonPrimitive.content == "error") throw IOException("jmap error")
            first[1].jsonObject
        }

    /** Modern servers resolve query IDs in one request. Older ones can still return the query and accept explicit IDs. */
    fun emailPage(baseUrl: String, filter: JsonObject, position: Int, limit: Int = PAGE_SIZE): ApiResult<EmailPage> {
        val query = buildJsonObject { put("filter", filter); put("position", position); put("limit", limit) }
        val lookup = buildJsonObject {
            put("#ids", buildJsonObject { put("resultOf", "q"); put("name", "Email/query"); put("path", "/ids") })
        }
        val page = jmap(baseUrl, listOf(jmapMethod("Email/query", query, "q"), jmapMethod("Email/get", lookup, "g"))) { responses ->
            val byMethod = responses.map { it.jsonArray }.associateBy { it[0].jsonPrimitive.content }
            val result = byMethod["Email/query"]?.get(1)?.jsonObject ?: throw IOException("jmap query error")
            val get = byMethod["Email/get"]?.get(1)?.jsonObject
            result to get
        }
        if (page !is ApiResult.Ok) return page.map { EmailPage(0, emptyList()) }
        val (result, get) = page.value
        val ids = result["ids"]?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
        val total = result["total"]?.jsonPrimitive?.intOrNull ?: ids.size
        if (ids.isEmpty()) return ApiResult.Ok(EmailPage(total, emptyList()))
        val list = if (get?.get("list")?.jsonArray.isNullOrEmpty()) {
            val fallback = jmapRaw(baseUrl, "Email/get", buildJsonObject { put("ids", JsonArray(ids.map(::JsonPrimitive))) })
            if (fallback !is ApiResult.Ok) return fallback.map { EmailPage(0, emptyList()) }
            fallback.value["list"]?.jsonArray
        } else get?.get("list")?.jsonArray
        val matches = result["attachmentMatches"] as? JsonObject
        val byId = list.orEmpty().map {
            val email = json.decodeFromJsonElement<ApiEmail>(it)
            val match = matches?.get(email.id)?.let { entry -> json.decodeFromJsonElement<ApiAttachmentMatch>(entry) }
            email.copy(attachmentMatch = match)
        }.associateBy { it.id }
        return ApiResult.Ok(EmailPage(total, ids.mapNotNull { byId[it] }))
    }

    fun emailIds(baseUrl: String, filter: JsonObject, limit: Int): ApiResult<List<String>> =
        jmapRaw(baseUrl, "Email/query", buildJsonObject { put("filter", filter); put("position", 0); put("limit", limit) })
            .map { row -> row["ids"]?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty() }

    fun notificationInboxIds(baseUrl: String): ApiResult<List<String>> {
        val result = getJson(baseUrl, "/api/notifications/unread-inbox-ids") {
            json.parseToJsonElement(it).jsonObject["ids"]?.jsonArray?.map { id -> id.jsonPrimitive.content }.orEmpty()
        }
        if (result is ApiResult.Failed && result.status == 404) {
            return emailIds(baseUrl, MailQuery.filter(MailQuery.UNIFIED, "u:inbox", Quick.Unread), 30)
        }
        return result
    }

    fun viewerSearchConfig(baseUrl: String) =
        getJson(baseUrl, "/api/viewer-search") { json.decodeFromString<ViewerSearchConfig>(it) }

    fun viewerSearch(baseUrl: String, query: String, position: Int) =
        getJson(baseUrl, "/api/viewer-search/results?q=" + java.net.URLEncoder.encode(query, "UTF-8") + "&position=$position") {
            json.decodeFromString<ViewerSearchPage>(it)
        }

    fun mailboxes(baseUrl: String, scope: String): ApiResult<List<ApiMailbox>> {
        val args = buildJsonObject { if (scope != "unified") put("scope", scope) }
        return jmapRaw(baseUrl, "Mailbox/get", args).map { v -> v["list"]?.jsonArray?.map { json.decodeFromJsonElement<ApiMailbox>(it) }.orEmpty() }
    }

    fun categories(baseUrl: String) = getJson(baseUrl, "/api/categories") { json.decodeFromString<ApiCategoryOverview>(it) }
    fun accounts(baseUrl: String) = getJson(baseUrl, "/api/accounts") { json.decodeFromString<List<ApiAccountStatus>>(it) }
    fun labels(baseUrl: String, scope: String = "unified") =
        getJson(baseUrl, "/api/labels" + if (scope != "unified") "?scope=$scope" else "") { json.decodeFromString<List<ApiLabel>>(it) }
    fun views(baseUrl: String) = getJson(baseUrl, "/api/views") { json.decodeFromString<List<ApiSavedView>>(it) }
    fun alerts(baseUrl: String) = getJson(baseUrl, "/api/alerts/summary") { json.decodeFromString<AlertSummary>(it) }
    fun contacts(baseUrl: String, query: String, autoSaved: Boolean = false) =
        getJson(baseUrl, "/api/contacts?filter=${if (autoSaved) "auto" else "mine"}&q=" + java.net.URLEncoder.encode(query, "UTF-8")) {
            json.decodeFromString<List<ApiDirectoryContact>>(it)
        }

    fun setContactTrust(baseUrl: String, id: Int, trusted: Boolean) =
        call(baseUrl, "/api/contacts/bulk", buildJsonObject {
            putJsonArray("ids") { add(id) }
            put("action", if (trusted) "trust" else "untrust")
        }.toString()) { }

    fun keepContact(baseUrl: String, id: Int) = call(baseUrl, "/api/contacts/$id/promote", "{}") { }

    fun addSender(baseUrl: String, sender: ApiAddress, accountId: Int) =
        call(baseUrl, "/api/contacts/add-sender", buildJsonObject {
            put("email", sender.email); put("name", sender.name); put("accountId", accountId)
        }.toString()) { }

    fun createFollowup(baseUrl: String, emailId: String, dueAt: Long) =
        call(baseUrl, "/api/followups", buildJsonObject { put("emailId", emailId); put("dueAt", dueAt) }.toString()) {
            json.parseToJsonElement(it).jsonObject.getValue("id").jsonPrimitive.long
        }

    fun cancelFollowup(baseUrl: String, id: Long) = call(baseUrl, "/api/followups/$id", null, method = "DELETE") { }

    /** Mailbox notifications use the same logged-in session as the inbox. */
    fun mailChanges(baseUrl: String) = callbackFlow {
        val request = Request.Builder().url(baseUrl.trimEnd('/') + "/api/ws").build()
        val socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { trySend(Unit) }
            override fun onMessage(webSocket: WebSocket, text: String) {
                val event = runCatching { json.parseToJsonElement(text).jsonObject["type"]?.jsonPrimitive?.content }.getOrNull()
                if (event in setOf("newMail", "stateChange", "notifications")) trySend(Unit)
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { close() }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { close() }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { close() }
        })
        awaitClose { socket.cancel() }
    }.conflate()

    fun suggestContacts(baseUrl: String, q: String) =
        getJson(baseUrl, "/api/contacts/suggest?q=" + java.net.URLEncoder.encode(q, "UTF-8")) { json.decodeFromString<List<ApiContactSuggestion>>(it) }
    fun mode(baseUrl: String) = getJson(baseUrl, "/api/mode") { json.decodeFromString<ModeResponse>(it) }

    fun bulk(baseUrl: String, ids: List<String>, action: String, value: kotlinx.serialization.json.JsonElement? = null): ApiResult<BulkResult> =
        call(baseUrl, "/api/bulk", json.encodeToString(BulkRequest(ids, action, value))) { json.decodeFromString<BulkResult>(it) }

    fun undo(baseUrl: String, token: String): ApiResult<Unit> =
        call(baseUrl, "/api/bulk/undo", json.encodeToString(UndoRequest(token))) { }

    // ---- drawer, labels, settings (T9.4) ----

    /** The signed-in user's synced settings (the web app's `settings_json`, which holds the sidebar layout). */
    fun userSettings(baseUrl: String) = getJson(baseUrl, "/api/me") {
        json.parseToJsonElement(it).jsonObject["settings"] as? JsonObject ?: JsonObject(emptyMap())
    }

    /** `PUT /api/settings` replaces the whole object, so callers send the merged object they just read. */
    fun saveUserSettings(baseUrl: String, settings: JsonObject): ApiResult<Unit> =
        call(baseUrl, "/api/settings", settings.toString(), method = "PUT") { }

    fun createLabel(baseUrl: String, name: String, color: String, parentId: Int?): ApiResult<Int> =
        call(baseUrl, "/api/labels", labelBody(name, color, parentId, true).toString()) { json.parseToJsonElement(it).jsonObject["id"]!!.jsonPrimitive.int }

    fun updateLabel(baseUrl: String, id: Int, name: String, color: String, parentId: Int?): ApiResult<Unit> =
        call(baseUrl, "/api/labels/$id", labelBody(name, color, parentId, true).toString(), method = "PUT") { }

    fun deleteLabel(baseUrl: String, id: Int): ApiResult<Unit> = call(baseUrl, "/api/labels/$id", null, method = "DELETE") { }

    private fun labelBody(name: String, color: String, parentId: Int?, withParent: Boolean) = buildJsonObject {
        put("name", name.trim()); put("color", color)
        if (withParent) put("parentId", parentId?.let { JsonPrimitive(it) } ?: JsonNull)
    }

    fun sharedLabelOffers(baseUrl: String) = getJson(baseUrl, "/api/labels/shared") { json.decodeFromString<List<ApiLabelOffer>>(it) }

    /** action = accept | reject | later */
    fun respondSharedLabels(baseUrl: String, accountId: Int, action: String): ApiResult<Unit> =
        call(baseUrl, "/api/labels/shared/$accountId/respond", buildJsonObject { put("action", action) }.toString()) { }

    fun serverSettings(baseUrl: String) = getJson(baseUrl, "/api/settings/server") { json.decodeFromString<ApiServerSettings>(it) }
    fun saveUndoSeconds(baseUrl: String, seconds: Int): ApiResult<Unit> =
        call(baseUrl, "/api/settings/server", buildJsonObject { put("undoSendSeconds", seconds) }.toString(), method = "PUT") { }

    fun notifications(baseUrl: String) =
        getJson(baseUrl, "/api/notifications/summary") {
            val summary = json.decodeFromString<ApiNotificationSummary>(it)
            // The app can still connect to a server that sends historical self-open notifications.
            val (legacy, visible) = summary.latest.partition { it.type == "mail.viewed" }
            summary.copy(latest = visible, unread = (summary.unread - legacy.count { !it.read }).coerceAtLeast(0))
        }

    fun markNotificationsRead(baseUrl: String, id: Long? = null): ApiResult<Unit> {
        val body = buildJsonObject {
            if (id == null) put("all", true) else put("ids", JsonArray(listOf(JsonPrimitive(id))))
        }
        return call(baseUrl, "/api/notifications/read", body.toString()) { }
    }

    fun acknowledgeMessageNotifications(baseUrl: String, id: String): ApiResult<Boolean> =
        call(baseUrl, "/api/message/$id/notifications/read", "{}") {
            json.parseToJsonElement(it).jsonObject["notificationsChanged"]?.jsonPrimitive?.booleanOrNull == true
        }

    fun mobileNotificationAccounts(baseUrl: String) =
        getJson(baseUrl, "/api/mobile/notification-accounts") { json.decodeFromString<MobileNotificationAccounts>(it) }

    fun saveMobileNotificationAccount(baseUrl: String, id: Int, enabled: Boolean) =
        call(baseUrl, "/api/mobile/notification-accounts/$id", buildJsonObject { put("enabled", enabled) }.toString(), method = "PUT") {
            json.decodeFromString<MobileNotificationAccount>(it)
        }

    fun notificationPrefs(baseUrl: String) = getJson(baseUrl, "/api/notification-prefs") { json.decodeFromString<ApiNotificationPrefs>(it) }
    /** Sends only the mute list; the server leaves the other notification settings alone. */
    fun saveMutedAccounts(baseUrl: String, ids: List<Int>): ApiResult<Unit> =
        call(baseUrl, "/api/notification-prefs", buildJsonObject { put("mutedAccountIds", JsonArray(ids.map { JsonPrimitive(it) })) }.toString(), method = "PUT") { }

    // ---- conversation (T9.5) ----

    /** Ids of every message in the thread, oldest first as the server returns them. */
    fun threadEmailIds(baseUrl: String, threadId: String): ApiResult<List<String>> {
        val body = buildJsonObject { put("ids", JsonArray(listOf(JsonPrimitive(threadId)))) }
        return jmapRaw(baseUrl, "Thread/get", body).map { v ->
            v["list"]?.jsonArray?.firstOrNull()?.jsonObject?.get("emailIds")?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
        }
    }

    fun emailsByIds(baseUrl: String, ids: List<String>): ApiResult<List<ApiEmail>> {
        if (ids.isEmpty()) return ApiResult.Ok(emptyList())
        return jmapRaw(baseUrl, "Email/get", buildJsonObject { put("ids", JsonArray(ids.map { JsonPrimitive(it) })) })
            .map { v -> v["list"]?.jsonArray?.map { json.decodeFromJsonElement<ApiEmail>(it) }.orEmpty() }
    }

    fun body(baseUrl: String, id: String, remote: Boolean) =
        getJson(baseUrl, "/api/message/$id/body" + if (remote) "?remote=1" else "") { json.decodeFromString<ApiBody>(it) }

    fun saveMessageNote(baseUrl: String, id: String, note: String) =
        call(baseUrl, "/api/message/$id/note", buildJsonObject { put("body", note) }.toString(), method = "PUT") { }

    fun messageActivity(baseUrl: String, id: String) =
        getJson(baseUrl, "/api/message/$id/activity") { json.decodeFromString<ApiMessageActivities>(it).items }

    fun undoMessageMove(baseUrl: String, id: String, event: Int) =
        call(baseUrl, "/api/message/$id/activity/$event/undo", "{}") { }

    fun why(baseUrl: String, id: String) = getJson(baseUrl, "/api/message/$id/why") { json.decodeFromString<ApiWhy>(it) }

    /** The correction sheet: `labelId` null = no label. Returns the correction id (for Undo). */
    fun correct(baseUrl: String, id: String, labelId: Int?, remember: Boolean): ApiResult<Int> =
        call(baseUrl, "/api/message/$id/correct", buildJsonObject {
            put("labelId", labelId?.let { JsonPrimitive(it) } ?: JsonNull); put("remember", remember)
        }.toString()) { json.parseToJsonElement(it).jsonObject["correctionId"]?.jsonPrimitive?.intOrNull ?: 0 }

    fun undoCorrection(baseUrl: String, correctionId: Int): ApiResult<Unit> = call(baseUrl, "/api/corrections/$correctionId/undo", "{}") { }

    /** partstat = ACCEPTED | DECLINED | TENTATIVE, like the web invite card. */
    fun rsvp(baseUrl: String, inviteId: Int, partstat: String): ApiResult<Unit> =
        call(baseUrl, "/api/invites/$inviteId/rsvp", buildJsonObject { put("partstat", partstat) }.toString()) { }

    /** Streams an attachment into `sink` (a SAF document or a cache file) – no storage permission needed. Returns bytes written. */
    fun downloadAttachment(baseUrl: String, emailId: String, partId: String, sink: java.io.OutputStream, maxBytes: Long = Long.MAX_VALUE): ApiResult<Long> {
        val req = Request.Builder().url("$baseUrl/api/blob/$emailId/$partId?download=1")
            .header("X-Seamless-Client", "android/$appVersion").header("X-Seamless-Device", deviceName).build()
        return try {
            client.newCall(req).execute().use { res ->
                when {
                    res.isSuccessful -> {
                        val body = res.body!!
                        if (body.contentLength() > maxBytes) return ApiResult.Failed(413, "Use Save to… for this large attachment.")
                        var written = 0L
                        body.byteStream().use { input ->
                            val buffer = ByteArray(8192)
                            while (true) {
                                val read = input.read(buffer)
                                if (read < 0) break
                                if (read > maxBytes - written) return ApiResult.Failed(413, "Use Save to… for this large attachment.")
                                sink.write(buffer, 0, read)
                                written += read
                            }
                        }
                        ApiResult.Ok(written)
                    }
                    res.code == 401 -> { jar.clear(); onUnauthorized(); ApiResult.Unauthorized }
                    else -> ApiResult.Failed(res.code, "Couldn't download that file (error ${res.code}).")
                }
            }
        } catch (e: IOException) { ApiResult.Network(describe(e)) }
    }

    /** Fetches a same-server resource for the message WebView (inline images) with the app's own cookies. */
    fun fetchForWebView(url: String): okhttp3.Response? = try {
        client.newCall(Request.Builder().url(url).header("X-Seamless-Client", "android/$appVersion").build()).execute()
    } catch (_: Exception) { null }

    fun identities(baseUrl: String) = getJson(baseUrl, "/api/identities") { json.decodeFromString<List<ApiIdentity>>(it) }


    // ---- compose (T9.6) ----

    fun signature(baseUrl: String, identityId: Int) = getJson(baseUrl, "/api/identities/$identityId/signature") { json.decodeFromString<SignatureResponse>(it).html }

    /** Which identity the server would reply from (the address the mail was delivered to). */
    fun matchIdentity(baseUrl: String, emailId: String) =
        call(baseUrl, "/api/identity/match", buildJsonObject { put("emailId", emailId) }.toString()) { json.parseToJsonElement(it).jsonObject }

    fun send(baseUrl: String, payload: JsonObject): ApiResult<SendResult> = call(baseUrl, "/api/send", payload.toString()) { json.decodeFromString<SendResult>(it) }

    /** Cancels a held send; the payload comes back so the compose screen can reopen exactly as it was. 409 = too late. */
    fun undoSend(baseUrl: String, jobId: Long): ApiResult<JsonObject> =
        call(baseUrl, "/api/send/undo", buildJsonObject { put("jobId", jobId) }.toString()) { json.parseToJsonElement(it).jsonObject["payload"]!!.jsonObject }

    fun saveDraft(baseUrl: String, payload: JsonObject): ApiResult<Unit> = call(baseUrl, "/api/draft", payload.toString()) { }

    fun schedule(baseUrl: String, payload: JsonObject, sendAt: Long): ApiResult<Unit> =
        call(baseUrl, "/api/schedule", JsonObject(payload + ("sendAt" to JsonPrimitive(sendAt))).toString()) { }

    /** Streams a phone file (SAF uri) to the server's temp store; the answer's id goes into the send payload. */
    fun upload(baseUrl: String, filename: String, mime: String, size: Long, open: () -> java.io.InputStream?): ApiResult<ApiUpload> {
        val body = object : okhttp3.RequestBody() {
            override fun contentType() = mime.toMediaType()
            override fun contentLength() = if (size > 0) size else -1
            override fun writeTo(sink: okio.BufferedSink) { (open() ?: throw IOException("Can't read that file.")).use { sink.writeAll(it.source()) } }
        }
        val multi = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM).addFormDataPart("file", filename, body).build()
        val req = Request.Builder().url("$baseUrl/api/upload").post(multi)
            .header("X-Seamless-Client", "android/$appVersion").header("X-Seamless-Device", deviceName).header("Accept", "application/json").build()
        return try {
            client.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty()
                when {
                    res.isSuccessful -> try { ApiResult.Ok(json.decodeFromString<ApiUpload>(text)) } catch (_: Exception) { ApiResult.Network("The server's answer wasn't understood.") }
                    res.code == 401 -> { jar.clear(); onUnauthorized(); ApiResult.Unauthorized }
                    res.code == 413 -> ApiResult.Failed(413, "That file is too big for the server.")
                    else -> ApiResult.Failed(res.code, errorMessage(res.code, text))
                }
            }
        } catch (e: IOException) { ApiResult.Network(describe(e)) }
    }

    /** The draft's / message's own address lists live in the JMAP row; its body is fetched with [body]. */
    fun draftsOf(baseUrl: String, accountId: Int): ApiResult<EmailPage> =
        emailPage(baseUrl, MailQuery.filter("account:$accountId", "u:drafts", Quick.All), 0, 5)

    private fun <T> call(baseUrl: String, path: String, body: String?, isLogin: Boolean = false, method: String? = null, parse: (String) -> T): ApiResult<T> {
        val req = Request.Builder().url(baseUrl + path)
            .header("X-Seamless-Client", "android/$appVersion")
            .header("X-Seamless-Device", deviceName)
            .header("Accept", "application/json")
            .apply {
                when {
                    method == "DELETE" -> delete()
                    method != null -> method(method, (body ?: "{}").toRequestBody(jsonType))
                    body != null -> post(body.toRequestBody(jsonType))
                }
            }
            .build()
        return try {
            client.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty()
                when {
                    res.isSuccessful -> try { ApiResult.Ok(parse(text)) }
                        catch (_: Exception) { ApiResult.Network("That address answered, but it doesn't look like a Seamless server.") }
                    res.code == 401 && !isLogin -> { jar.clear(); onUnauthorized(); ApiResult.Unauthorized }
                    else -> ApiResult.Failed(res.code, errorMessage(res.code, text))
                }
            }
        } catch (e: IOException) {
            ApiResult.Network(describe(e))
        } catch (e: IllegalArgumentException) {
            ApiResult.Network("That doesn't look like a web address.")
        }
    }

    private fun errorMessage(code: Int, text: String): String {
        val fromServer = try { json.decodeFromString<ErrorBody>(text).error } catch (_: Exception) { "" }
        if (fromServer.isNotBlank()) return fromServer.replaceFirstChar { it.uppercase() }.let { if (it.endsWith(".")) it else "$it." }
        return when (code) {
            429 -> "Too many attempts. Wait a few minutes and try again."
            in 500..599 -> "The server had a problem. Try again in a moment."
            404 -> "That address answered, but it doesn't look like a Seamless server."
            else -> "Something went wrong (error $code)."
        }
    }

    private fun describe(e: IOException): String = when (e) {
        is java.net.UnknownHostException -> "Can't find that server. Check the address and your connection."
        is java.net.SocketTimeoutException -> "The server took too long to answer."
        is java.net.ConnectException -> "Can't reach the server. Is it running, and are you online?"
        is javax.net.ssl.SSLException -> "The server's security certificate isn't trusted."
        else -> e.message?.takeIf { it.startsWith("Plain http") } ?: "Can't reach the server. Check your connection."
    }
}
