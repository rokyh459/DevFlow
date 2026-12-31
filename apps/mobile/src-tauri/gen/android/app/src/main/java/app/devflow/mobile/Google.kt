package app.devflow.mobile

import android.accounts.Account
import android.app.Activity
import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import org.json.JSONArray
import org.json.JSONObject

/**
 * A Google token for the accounts on this phone, from Google Play services (mobile/web/google.ts asks for it). Google knows
 * the app by its package name and signing key, for which its Cloud project has an Android client; no secret is in the app.
 * Main thread only.
 */
object Google {
    const val CANCELLED = "Google sign-in was cancelled."
    private const val AGAIN = "Google needs you to sign in again."

    /** `interactive`: Google may show its own screens. `refused`: tokens Google may no longer take; Play services would go on giving them. */
    fun token(context: Context, args: JSONObject, answer: (Any?) -> Unit, fail: (Exception) -> Unit) {
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) != ConnectionResult.SUCCESS)
            return fail(Exception("Google’s sign-in needs an up-to-date Google Play services on this phone."))
        val client = Identity.getAuthorizationClient(context)
        val interactive = args.getBoolean("interactive")
        val scopes = args.getJSONArray("scopes").let { a -> List(a.length()) { Scope(a.getString(it)) } }
        val refused = args.getJSONArray("refused").let { a -> List(a.length()) { a.getString(it) } }
        val request = AuthorizationRequest.builder().setRequestedScopes(scopes).run {
            if (args.getBoolean("choose")) setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT)
            else if (!args.isNull("account")) setAccount(Account(args.getString("account"), "com.google"))
            build()
        }
        val failed = { e: Exception -> fail(plain(e)) }
        val give = { r: AuthorizationResult ->
            val token = r.accessToken
            if (token == null) fail(Exception(AGAIN)) else answer(JSONObject().put("token", token).put("scopes", JSONArray(r.grantedScopes)))
        }
        fun ask(fresh: Boolean) {
            client.authorize(request).addOnFailureListener(failed).addOnSuccessListener { r ->
                val pending = r.pendingIntent
                val token = r.accessToken
                if (r.hasResolution() && pending != null) {
                    if (!interactive) return@addOnSuccessListener fail(Exception(AGAIN))
                    try { MainActivity.forResult(pending.intentSender) { code, data ->
                        try { if (data == null) fail(Exception(if (code == Activity.RESULT_OK) AGAIN else CANCELLED)) else give(client.getAuthorizationResultFromIntent(data)) }
                        catch (e: Exception) { failed(e) }
                    } } catch (e: Exception) { failed(e) }
                }
                // One that was refused; or connecting again without a question, when it may be from before the person took the access back.
                else if (!fresh && token != null && (interactive || token in refused)) client.clearToken(ClearTokenRequest.builder().setToken(token).build()).addOnCompleteListener { ask(true) }
                else give(r)
            }
        }
        ask(false)
    }

    /** Google's codes in words. Without an Android client for this package and key it answers "developer error", or an internal one that names the console. */
    private fun plain(e: Exception): Exception {
        val code = (e as? ApiException)?.statusCode ?: return e
        return Exception(when {
            code == CommonStatusCodes.CANCELED -> CANCELLED
            code == CommonStatusCodes.DEVELOPER_ERROR || Regex("28444|developer console", RegexOption.IGNORE_CASE).containsMatchIn(e.message ?: "") ->
                "Google isn’t set up for this app: its Google Cloud project has no Android client for this package and signing key."
            code == CommonStatusCodes.NETWORK_ERROR -> "Google couldn’t be reached."
            code == CommonStatusCodes.SIGN_IN_REQUIRED || code == CommonStatusCodes.RESOLUTION_REQUIRED -> AGAIN
            else -> "Google said: ${e.message}"
        }, e)
    }
}
