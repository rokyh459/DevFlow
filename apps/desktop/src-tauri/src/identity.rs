//! chrome.identity.launchWebAuthFlow for Google, on the desktop.
//!
//! Google refuses to sign in inside an app's own web view, and the extension's way (a token for an hour, renewed in
//! a hidden Chrome window) needs Chrome's own sign-in. So the app uses Google's flow for installed apps: the
//! person's browser, back to a port on 127.0.0.1, a code with PKCE, and a refresh token kept on this computer that
//! renews the hour-long token without a window.
//!
//! The app's code doesn't know: it asks for a token the extension's way (`response_type=token`) and gets back the
//! address Chrome would have given it, with `#access_token=…&expires_in=…&scope=…&state=…`.
//!
//! It needs a Google OAuth client of the "Desktop app" type: DEVFLOW_GOOGLE_CLIENT_ID and
//! DEVFLOW_GOOGLE_CLIENT_SECRET, when building or when starting the app. (A desktop client's secret is not secret:
//! Google says so, and PKCE is what protects the code.)

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs, path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager, State};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::Mutex,
};
use url::Url;

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const USERINFO: &str = "https://openidconnect.googleapis.com/v1/userinfo";
/// What chrome.ts says the redirect address is; the answer comes back on it.
const BACK: &str = "http://127.0.0.1/devflow-oauth";

pub struct Identity {
    /// One sign-in at a time, as in Chrome.
    busy: Mutex<()>,
    file: PathBuf,
}

impl Identity {
    pub fn new(dir: PathBuf) -> Self {
        Identity { busy: Mutex::new(()), file: dir.join("google-refresh.json") }
    }
    /// Refresh tokens by Google account address.
    fn tokens(&self) -> HashMap<String, String> {
        fs::read(&self.file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }
    fn save(&self, all: &HashMap<String, String>) {
        let _ = crate::link::write_private(&self.file, &serde_json::to_vec(all).unwrap());
    }
    fn keep(&self, email: &str, refresh: &str) {
        let mut all = self.tokens();
        all.insert(email.to_string(), refresh.to_string());
        self.save(&all);
    }
}

/// Google was disconnected: give its token back, and forget it.
#[tauri::command]
pub async fn google_forget(identity: State<'_, Identity>, email: String) -> Result<(), String> {
    let mut all = identity.tokens();
    if let Some(refresh) = all.remove(&email) {
        identity.save(&all);
        let _ = reqwest::Client::new().post("https://oauth2.googleapis.com/revoke").form(&[("token", refresh)]).send().await;
    }
    Ok(())
}

/// The Desktop app client: from google-client.json in DevFlow's data folder (`{"id": …, "secret": …}`), else from
/// the environment when started, else the one built in (apps/desktop/google-client.env).
fn client(dir: &std::path::Path) -> Result<(String, String), String> {
    #[derive(Deserialize)]
    struct File { id: String, secret: String }
    if let Some(f) = fs::read(dir.join("google-client.json")).ok().and_then(|b| serde_json::from_slice::<File>(&b).ok()) {
        return Ok((f.id, f.secret));
    }
    let id = std::env::var("DEVFLOW_GOOGLE_CLIENT_ID").ok().or(option_env!("DEVFLOW_GOOGLE_CLIENT_ID").map(String::from));
    let secret = std::env::var("DEVFLOW_GOOGLE_CLIENT_SECRET").ok().or(option_env!("DEVFLOW_GOOGLE_CLIENT_SECRET").map(String::from));
    match (id, secret) {
        (Some(id), Some(secret)) if !id.is_empty() && !secret.is_empty() => Ok((id, secret)),
        _ => Err(format!(
            "DevFlow’s desktop app has no Google client yet. Make a “Desktop app” OAuth client in Google Cloud and put {{\"id\": \"…\", \"secret\": \"…\"}} in {}.",
            dir.join("google-client.json").display()
        )),
    }
}

#[derive(Deserialize)]
struct TokenAnswer {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
    error: Option<String>,
}

/// The address Chrome would have come back with.
fn answer(params: &[(&str, &str)]) -> String {
    let mut u = Url::parse(BACK).unwrap();
    let hash: String = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(params).finish();
    u.set_fragment(Some(&hash));
    u.to_string()
}

fn token_answer(t: &TokenAnswer, state: &str) -> String {
    let expires = t.expires_in.unwrap_or(3600).to_string();
    answer(&[
        ("access_token", t.access_token.as_deref().unwrap_or("")),
        ("token_type", "Bearer"),
        ("expires_in", &expires),
        ("scope", t.scope.as_deref().unwrap_or("")),
        ("state", state),
    ])
}

async fn post(form: &[(&str, &str)]) -> Result<TokenAnswer, String> {
    reqwest::Client::new().post(TOKEN).form(form).send().await.map_err(|e| e.to_string())?.json::<TokenAnswer>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn web_auth_flow(app: AppHandle, identity: State<'_, Identity>, url: String, interactive: bool) -> Result<String, String> {
    let asked = Url::parse(&url).map_err(|e| e.to_string())?;
    let q: HashMap<String, String> = asked.query_pairs().into_owned().collect();
    let state = q.get("state").cloned().unwrap_or_default();
    let scope = q.get("scope").cloned().unwrap_or_default();
    let hint = q.get("login_hint").cloned();
    let dir = identity.file.parent().map(std::path::Path::to_path_buf).unwrap_or_default();
    let (client_id, secret) = client(&dir)?;

    if !interactive {
        // Renew from the refresh token, without a window. Only for what was allowed already.
        let tokens = identity.tokens();
        let refresh = match &hint {
            // Never another account's: the extension may have signed in to this one.
            Some(h) => tokens.get(h),
            None if tokens.len() == 1 => tokens.values().next(),
            None => None,
        };
        let Some(refresh) = refresh else { return Ok(answer(&[("error", "interaction_required"), ("state", &state)])) };
        let t = post(&[("client_id", &client_id), ("client_secret", &secret), ("refresh_token", refresh), ("grant_type", "refresh_token")]).await?;
        if t.error.is_some() || t.access_token.is_none() {
            return Ok(answer(&[("error", "interaction_required"), ("state", &state)]));
        }
        let granted: Vec<&str> = t.scope.as_deref().unwrap_or("").split_whitespace().collect();
        let short = scope.split_whitespace().any(|s| !granted.contains(&s) && s.starts_with("https://"));
        if short {
            return Ok(answer(&[("error", "interaction_required"), ("state", &state)]));
        }
        return Ok(token_answer(&t, &state));
    }

    let _one = identity.busy.try_lock().map_err(|_| "Only one web auth flow may be active at a time.".to_string())?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}/devflow-oauth", listener.local_addr().map_err(|e| e.to_string())?.port());

    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    // Asked again each time, so Google always gives a refresh token for everything allowed so far.
    let prompt = if q.get("prompt").is_some_and(|p| p.contains("select_account")) { "select_account consent" } else { "consent" };
    let mut go = Url::parse(AUTH).unwrap();
    {
        let mut p = go.query_pairs_mut();
        p.append_pair("client_id", &client_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", &redirect)
            .append_pair("scope", &scope)
            .append_pair("state", &state)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("access_type", "offline")
            .append_pair("include_granted_scopes", "true")
            .append_pair("prompt", prompt);
        if let Some(h) = &hint {
            p.append_pair("login_hint", h);
        }
    }
    tauri_plugin_opener::open_url(go.as_str(), None::<&str>).map_err(|e| e.to_string())?;

    // The browser comes back here; anything else it asks for (an icon) gets nothing. Five minutes, then cancelled.
    let back = tokio::time::timeout(Duration::from_secs(300), async {
        loop {
            let (mut socket, _) = listener.accept().await.map_err(|e| e.to_string())?;
            let mut buf = vec![0u8; 8192];
            let n = socket.read(&mut buf).await.unwrap_or(0);
            let head = String::from_utf8_lossy(&buf[..n]);
            let path = head.split_whitespace().nth(1).unwrap_or("/").to_string();
            if !path.starts_with("/devflow-oauth") {
                let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                continue;
            }
            let page = "<!doctype html><meta charset=utf-8><title>DevFlow</title><body style=\"font:16px system-ui;display:grid;place-items:center;height:90vh;color:#444\"><p>Done. You can close this tab and go back to DevFlow.</p>";
            let reply = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len());
            let _ = socket.write_all(reply.as_bytes()).await;
            return Ok::<_, String>(Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| e.to_string())?);
        }
    })
    .await
    .map_err(|_| "The sign-in was cancelled: it took too long.".to_string())??;
    if let Some(w) = app.get_webview_window(crate::windows::MAIN) {
        let _ = w.set_focus();
    }

    let got: HashMap<String, String> = back.query_pairs().into_owned().collect();
    if got.get("state").map(String::as_str) != Some(state.as_str()) {
        return Ok(answer(&[("error", "state_mismatch"), ("state", "")]));
    }
    if let Some(e) = got.get("error") {
        return Ok(answer(&[("error", e), ("state", &state)]));
    }
    let code = got.get("code").ok_or("Google didn’t send a code.")?;
    let t = post(&[
        ("client_id", &client_id),
        ("client_secret", &secret),
        ("code", code),
        ("code_verifier", &verifier),
        ("redirect_uri", &redirect),
        ("grant_type", "authorization_code"),
    ])
    .await?;
    if let Some(e) = &t.error {
        return Err(format!("Google refused the sign-in: {e}"));
    }
    if let (Some(access), Some(refresh)) = (&t.access_token, &t.refresh_token) {
        let me: Map<String, Value> = reqwest::Client::new().get(USERINFO).bearer_auth(access).send().await.map_err(|e| e.to_string())?.json().await.unwrap_or_default();
        if let Some(email) = me.get("email").and_then(Value::as_str) {
            identity.keep(email, refresh);
        }
    }
    Ok(token_answer(&t, &state))
}
