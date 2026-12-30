package au.sam.seamless

import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.BitmapFactory
import android.os.PersistableBundle
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
private fun CopySecret(label: String, value: String) {
    val context = LocalContext.current
    var feedback by remember(value) { mutableStateOf("") }
    OutlinedButton(onClick = {
        feedback = runCatching {
            val clip = ClipData.newPlainText(label, value)
            clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
            context.getSystemService(ClipboardManager::class.java)!!.setPrimaryClip(clip)
            "Copied"
        }.getOrDefault("Could not copy. Enter it manually.")
    }) { Text("Copy $label") }
    if (feedback.isNotEmpty()) Text(feedback, style = MaterialTheme.typography.labelMedium)
}

// Owned by the signed-in settings model, so switching apps, rotation or app
// lock can recreate the dialog without writing keys into saved instance state.
class AuthenticatorFlow(private val api: Api, private val base: String, private val scope: kotlinx.coroutines.CoroutineScope) {
    var status by mutableStateOf<SecurityStatus?>(null); private set
    var setup by mutableStateOf<AuthenticatorSetup?>(null); private set
    var codes by mutableStateOf<List<String>?>(null); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set

    private fun <T> request(work: () -> ApiResult<T>, done: (T) -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val response = withContext(Dispatchers.IO) { work() }
            busy = false
            when (response) {
                is ApiResult.Ok -> done(response.value)
                is ApiResult.Network -> error = response.message
                is ApiResult.Failed -> error = response.message
                ApiResult.Unauthorized -> error = "Sign in again to continue."
            }
        }
    }
    fun load() = request({ api.securityStatus(base) }) { status = it }
    fun start() = request({ api.startAuthenticator(base) }) { setup = it }
    fun confirm(code: String) = request({ api.confirmAuthenticator(base, code) }) {
        codes = it.recoveryCodes
        setup = null
    }
}

@Composable
fun AuthenticatorDialog(flow: AuthenticatorFlow, email: String, close: () -> Unit) {
    var code by remember { mutableStateOf("") }
    val status = flow.status
    val busy = flow.busy
    val error = flow.error
    val enrollment = flow.setup
    val recovery = flow.codes
    AlertDialog(
        properties = DialogProperties(securePolicy = SecureFlagPolicy.SecureOn),
        onDismissRequest = { if (!busy && recovery == null) close() },
        title = { Text(if (recovery == null) "Two-factor sign-in" else "Save your recovery codes") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                when {
                    recovery != null -> {
                        Text("Two-factor sign-in is on. Keep these codes somewhere safe. Each works once and this list is shown only now.")
                        val text = recovery.joinToString("\n")
                        Text(text, fontFamily = FontFamily.Monospace)
                        CopySecret("recovery codes", text)
                    }
                    enrollment != null -> {
                        Text("Scan this QR code on another device. On this phone, copy the setup key and add a time-based account in your authenticator.")
                        val qr = remember(enrollment) {
                            runCatching {
                                val bytes = Base64.decode(enrollment.qr.substringAfter(','), Base64.DEFAULT)
                                BitmapFactory.decodeByteArray(bytes, 0, bytes.size).asImageBitmap()
                            }.getOrNull()
                        }
                        if (qr != null) Image(qr, "Authenticator QR code",
                            Modifier.align(Alignment.CenterHorizontally).size(190.dp).background(Color.White).padding(12.dp))
                        Text(email, style = MaterialTheme.typography.labelLarge)
                        Text(enrollment.secret, fontFamily = FontFamily.Monospace)
                        CopySecret("setup key", enrollment.secret)
                        Text("Keep this key private. Anyone with it can generate your codes.")
                        OutlinedTextField(code, { code = it.filter { c -> c in '0'..'9' }.take(6) },
                            label = { Text("6-digit code") }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
                    }
                    status?.totp == true -> Text("Authenticator codes are on. You have ${status.recoveryCodesLeft} recovery codes left. Manage recovery codes in Settings → Security on the web.")
                    status != null -> Text("After your password, enter a 6-digit code from Google Authenticator or a compatible app. This applies to both web and Android.")
                }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            when {
                recovery != null -> Button(onClick = close) { Text("I’ve saved them") }
                enrollment != null -> Button(enabled = !busy && code.length == 6, onClick = {
                    flow.confirm(code)
                    code = ""
                }) { Text("Turn on") }
                status?.totp == true -> TextButton(onClick = close) { Text("Done") }
                status != null -> Button(enabled = !busy, onClick = {
                    flow.start()
                }) { Text("Set up authenticator app") }
                error != null -> TextButton(onClick = flow::load) { Text("Retry") }
            }
        },
        dismissButton = {
            if (recovery == null && status?.totp != true) TextButton(enabled = !busy, onClick = close) { Text("Cancel") }
        },
    )
}
