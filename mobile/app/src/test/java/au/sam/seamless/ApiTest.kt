package au.sam.seamless
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class ApiTest {
    private lateinit var server: MockWebServer
    private lateinit var base: String
    private lateinit var api: Api
    private var unauthorized = 0
    private fun res(name: String) = javaClass.classLoader!!.getResource(name)!!.readText()

    @Before fun up() {
        server = MockWebServer().also { it.start() }
        base = server.url("/").toString().trimEnd('/')
        api = Api(PersistentCookieJar(MemoryStore()), "0.1.0", "Test Phone", allowEmulatorHost = true, onUnauthorized = { unauthorized++ })
    }
    @After fun down() { server.shutdown() }

    @Test fun parsesRealServerSamples() {
        val out = Api(PersistentCookieJar(MemoryStore()), "0", "d").json.decodeFromString<MeResponse>(res("me_signed_out.json"))
        assertFalse(out.loggedIn); assertEquals("Seamless", out.server?.name); assertEquals("2.0.0", out.server?.version)
        val inn = Api(PersistentCookieJar(MemoryStore()), "0", "d").json.decodeFromString<MeResponse>(res("me_signed_in.json"))
        assertTrue(inn.loggedIn); assertEquals("reallybasic@gmail.com", inn.user?.email); assertEquals("admin", inn.user?.role)
        val cfg = Api(PersistentCookieJar(MemoryStore()), "0", "d").json.decodeFromString<MobileConfig>(res("mobile_config.json"))
        assertEquals("live", cfg.mode)
    }

    @Test fun mailChangesUseTheSessionAndEmitOnNewMail() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":true}""").addHeader("Set-Cookie", "smsession=abc; Path=/; Max-Age=3600"))
        assertTrue(api.login(base, "a@b.c", "pw") is ApiResult.Ok)
        server.takeRequest()
        val peer = CompletableDeferred<WebSocket>()
        server.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { peer.complete(webSocket) }
        }))
        var count = 0
        val updates = withTimeout(5_000) {
            api.mailChanges(base).onEach {
                if (++count == 1) peer.await().send("""{"type":"newMail"}""")
            }.take(2).toList()
        }
        assertEquals(2, updates.size)
        val request = server.takeRequest()
        assertEquals("/api/ws", request.path)
        assertEquals("smsession=abc", request.getHeader("Cookie"))
    }

    @Test fun contactSourcesAndFollowupRequestsMatchServerRoutes() {
        server.enqueue(MockResponse().setBody("[]"))
        assertTrue(api.contacts(base, "") is ApiResult.Ok)
        assertEquals("/api/contacts?filter=mine&q=", server.takeRequest().path)
        server.enqueue(MockResponse().setBody("""[{"id":4,"autoCreated":true,"trusted":true,"sentCount":2,"phones":[{"value":"+61412345678"}]}]"""))
        val contacts = (api.contacts(base, "Jane Smith", autoSaved = true) as ApiResult.Ok).value
        assertTrue(contacts.single().autoCreated)
        assertEquals(true, contacts.single().trusted)
        assertEquals(2, contacts.single().sentCount)
        assertEquals("+61412345678", contacts.single().phones.single().value)
        assertEquals("/api/contacts?filter=auto&q=Jane+Smith", server.takeRequest().path)

        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        assertTrue(api.setContactTrust(base, 4, false) is ApiResult.Ok)
        val update = server.takeRequest()
        assertEquals("/api/contacts/bulk", update.path)
        assertEquals("""{"ids":[4],"action":"untrust"}""", update.body.readUtf8())

        server.enqueue(MockResponse().setBody("""{"id":4}"""))
        assertEquals(4L, (api.createFollowup(base, "m17", 1234L) as ApiResult.Ok).value)
        assertEquals("""{"emailId":"m17","dueAt":1234}""", server.takeRequest().body.readUtf8())
        server.enqueue(MockResponse().setBody("""{"ok":true}"""))
        assertTrue(api.cancelFollowup(base, 4) is ApiResult.Ok)
        val cancel = server.takeRequest()
        assertEquals("DELETE", cancel.method)
        assertEquals("/api/followups/4", cancel.path)
    }

    @Test fun serverInfoShowsNameAndVersion() {
        server.enqueue(MockResponse().setBody(res("me_signed_out.json")))
        val r = api.serverInfo(base) as ApiResult.Ok
        assertEquals("2.0.0", r.value.server?.version)
        val req = server.takeRequest()
        assertEquals("android/0.1.0", req.getHeader("X-Seamless-Client"))
        assertEquals("Test Phone", req.getHeader("X-Seamless-Device"))
    }

    @Test fun notSeamlessIsExplained() {
        server.enqueue(MockResponse().setBody("{\"hello\":1}"))
        assertTrue(api.serverInfo(base) is ApiResult.Failed)
        server.enqueue(MockResponse().setBody("<html>nope</html>"))
        assertTrue((api.serverInfo(base) as ApiResult.Network).message.contains("Seamless"))
        server.enqueue(MockResponse().setResponseCode(404).setBody("Not found"))
        assertTrue((api.serverInfo(base) as ApiResult.Failed).message.contains("Seamless"))
    }

    @Test fun wrongPasswordUsesServerWordsAndIsNotAnAppSignOut() {
        server.enqueue(MockResponse().setResponseCode(401).setBody("{\"error\":\"wrong email or password\"}"))
        val r = api.login(base, "a@b.c", "x") as ApiResult.Failed
        assertEquals(401, r.status); assertEquals("Wrong email or password.", r.message)
        assertEquals(0, unauthorized)
    }

    @Test fun rateLimitAndServerErrorsGetPlainWords() {
        server.enqueue(MockResponse().setResponseCode(429).setBody("{\"error\":\"too many attempts, try later\"}"))
        assertEquals("Too many attempts, try later.", (api.login(base, "a@b.c", "x") as ApiResult.Failed).message)
        server.enqueue(MockResponse().setResponseCode(502).setBody("<html>bad gateway</html>"))
        assertTrue((api.login(base, "a@b.c", "x") as ApiResult.Failed).message.contains("problem"))
    }

    @Test fun authenticatorSetupRequiresConfirmationAndPreservesLeadingZeros() {
        server.enqueue(MockResponse().setBody("""{"totp":false,"recoveryCodesLeft":0,"required":true}"""))
        val status = (api.securityStatus(base) as ApiResult.Ok).value
        assertFalse(status.totp)
        assertTrue(status.required)
        assertEquals("/api/security", server.takeRequest().path)
        server.enqueue(MockResponse().setBody("""{"qr":"data:image/png;base64,abc","secret":"TESTKEY","uri":"unused"}"""))
        val setup = (api.startAuthenticator(base) as ApiResult.Ok).value
        assertEquals("TESTKEY", setup.secret)
        assertTrue(setup.qr.startsWith("data:image/png"))
        assertEquals("/api/security/totp/start", server.takeRequest().path)
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"error":"code did not match"}"""))
        assertTrue(api.confirmAuthenticator(base, "000000") is ApiResult.Failed)
        server.takeRequest()
        server.enqueue(MockResponse().setBody("""{"ok":true,"recoveryCodes":["one","two"]}"""))
        assertEquals(listOf("one","two"), (api.confirmAuthenticator(base, "012345") as ApiResult.Ok).value.recoveryCodes)
        val req = server.takeRequest()
        assertEquals("/api/security/totp/confirm", req.path)
        assertEquals("""{"code":"012345"}""", req.body.readUtf8())
    }

    @Test fun mfaStepAndCookieSession() {
        server.enqueue(MockResponse().setBody("{\"ok\":false,\"mfaRequired\":true,\"mfaToken\":\"t1\"}"))
        val l = (api.login(base, "a@b.c", "pw") as ApiResult.Ok).value
        assertTrue(l.mfaRequired); assertEquals("t1", l.mfaToken)
        server.takeRequest()
        server.enqueue(MockResponse().setBody("{\"ok\":true}").addHeader("Set-Cookie", "smsession=abc; Path=/; HttpOnly; Max-Age=7776000"))
        assertTrue(api.loginMfa(base, "t1", " 123456 ") is ApiResult.Ok)
        assertEquals("{\"mfaToken\":\"t1\",\"code\":\"123456\"}", server.takeRequest().body.readUtf8())
        assertTrue(api.jar.hasCookies())
        server.enqueue(MockResponse().setBody(res("me_signed_in.json")))
        assertTrue(api.me(base) is ApiResult.Ok)
        assertEquals("smsession=abc", server.takeRequest().getHeader("Cookie"))
    }

    @Test fun revokedSessionClearsCookiesAndNotifiesOnce() {
        server.enqueue(MockResponse().setBody("{\"ok\":true}").addHeader("Set-Cookie", "smsession=abc; Path=/; Max-Age=7776000"))
        api.login(base, "a@b.c", "pw")
        assertTrue(api.jar.hasCookies())
        server.enqueue(MockResponse().setResponseCode(401).setBody("{\"error\":\"unauthorized\"}"))
        assertTrue(api.mobileConfig(base) is ApiResult.Unauthorized)
        assertFalse(api.jar.hasCookies())
        assertEquals(1, unauthorized)
    }

    @Test fun networkFailuresBecomeWords() {
        val dead = base
        server.shutdown()
        val r = api.me(dead) as ApiResult.Network
        assertTrue(r.message.isNotBlank())
        assertTrue((api.me("http://nonexistent.invalid") as ApiResult.Network).message.isNotBlank())
    }

    @Test fun plainHttpToPublicHostIsBlockedBeforeSending() {
        val r = api.me("http://example.com") as ApiResult.Network
        assertTrue(r.message.contains("home network"))
    }

    @Test fun sessionRemembersAddressAndForgetsCookie() {
        val store = MemoryStore(); val jar = PersistentCookieJar(store)
        val s = Session(store, jar)
        assertFalse(s.hasSession)
        s.serverUrl = base
        jar.saveFromResponse(base.toHttpUrl(), listOf(okhttp3.Cookie.Builder().name("smsession").value("x").hostOnlyDomain(server.hostName).path("/").expiresAt(System.currentTimeMillis() + 100000).build()))
        assertTrue(s.hasSession)
        s.clear()
        assertFalse(s.hasSession); assertEquals(base, s.serverUrl)
    }
}
