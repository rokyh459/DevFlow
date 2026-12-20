//! DevFlow's windows: `main` (the full page, DevFlow's one "tab"), `quick` (the toolbar popup as a small window)
//! and `background` (never shown: it does what the extension's service worker does). Closing main or quick only
//! hides them; DevFlow keeps working in the tray until Quit.

use serde::Serialize;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const MAIN: &str = "main";
pub const QUICK: &str = "quick";
pub const BACKGROUND: &str = "background";

/// A profile of its own (DEVFLOW_PROFILE=<name>): its own settings and its own web data, for tests and for trying
/// things without touching the real DevFlow. Every window of one app shares one web data folder, so they share
/// the database.
pub fn profile() -> Option<String> {
    std::env::var("DEVFLOW_PROFILE").ok().filter(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
}

pub fn data_dir(app: &AppHandle) -> tauri::Result<std::path::PathBuf> {
    let base = app.path().app_data_dir()?;
    Ok(match profile() {
        Some(p) => base.join("profiles").join(p),
        None => base,
    })
}

fn builder<'a>(app: &'a AppHandle, label: &'a str, url: &str) -> tauri::Result<WebviewWindowBuilder<'a, tauri::Wry, AppHandle>> {
    let b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()));
    Ok(if profile().is_some() { b.data_directory(data_dir(app)?.join("webview")) } else { b })
}

pub fn background(app: &AppHandle) -> tauri::Result<()> {
    if app.get_webview_window(BACKGROUND).is_none() {
        builder(app, BACKGROUND, "background.html")?
            .title("DevFlow background")
            .visible(false)
            .skip_taskbar(true)
            .build()?;
    }
    Ok(())
}

/// The main window, made the first time (at `path`, e.g. `index.html#/home`) and shown and focused after that.
pub fn main(app: &AppHandle, path: Option<&str>) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(MAIN) {
        if let Some(path) = path {
            // Same page, another address: as in a tab, only the hash moves and the app follows it.
            let target = serde_json::to_string(&format!("/{}", path.trim_start_matches('/'))).unwrap();
            w.eval(&format!("location.pathname + location.search + location.hash === {target} || location.assign({target})"))?;
        }
        w.unminimize()?;
        w.show()?;
        w.set_focus()?;
        return Ok(w);
    }
    let w = builder(app, MAIN, path.unwrap_or("index.html").trim_start_matches('/'))?
        .title("DevFlow")
        .inner_size(1280.0, 820.0)
        .min_inner_size(360.0, 480.0)
        .center()
        .build()?;
    let hide = w.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = hide.hide();
        }
    });
    Ok(w)
}

/// Quick capture: the popup's 800×600, over other windows, gone when closed.
pub fn quick(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(QUICK) {
        w.show()?;
        return w.set_focus();
    }
    let w = builder(app, QUICK, "quick.html")?
        .title("DevFlow · Quick capture")
        .inner_size(800.0, 600.0)
        .resizable(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .build()?;
    let hide = w.clone();
    w.on_window_event(move |e| match e {
        tauri::WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = hide.hide();
        }
        // Like Chrome's popup: it goes when it loses the focus.
        tauri::WindowEvent::Focused(false) => {
            let _ = hide.hide();
        }
        _ => {}
    });
    Ok(())
}

fn visible(app: &AppHandle, label: &str) -> bool {
    app.get_webview_window(label).and_then(|w| w.is_visible().ok()).unwrap_or(false)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Context {
    context_type: &'static str,
    document_url: &'static str,
    tab_id: i32,
    window_id: i32,
}

/// What chrome.runtime.getContexts would find: the main window as DevFlow's tab, when it is open.
#[tauri::command]
pub fn contexts(app: AppHandle) -> Vec<Context> {
    let mut list = vec![];
    if visible(&app, MAIN) {
        list.push(Context { context_type: "TAB", document_url: "index.html", tab_id: 1, window_id: 1 });
    }
    if visible(&app, QUICK) {
        list.push(Context { context_type: "POPUP", document_url: "quick.html", tab_id: -1, window_id: 2 });
    }
    list
}

#[tauri::command]
pub fn open_windows(app: AppHandle) -> Vec<u32> {
    [(MAIN, 1), (QUICK, 2)].into_iter().filter(|(l, _)| visible(&app, l)).map(|(_, id)| id).collect()
}

#[derive(Serialize)]
pub struct Tab {
    id: u32,
}

static NEXT_TAB: AtomicU32 = AtomicU32::new(100);

/// chrome.tabs.create / update: one of DevFlow's own pages opens in the main window, anything else in the
/// person's browser. `app_path` is set (by chrome.ts, which knows this app's address) for DevFlow's pages.
#[tauri::command]
pub fn open_url(app: AppHandle, url: String, app_path: Option<String>) -> Result<Tab, String> {
    if let Some(path) = app_path {
        main(&app, Some(&path)).map_err(|e| e.to_string())?;
        return Ok(Tab { id: 1 });
    }
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| e.to_string())?;
    Ok(Tab { id: NEXT_TAB.fetch_add(1, Ordering::Relaxed) })
}

/// The browser's tabs can't be seen from here: one opened there counts as open until whoever opened it stops waiting.
#[tauri::command]
pub fn tab_get(app: AppHandle, id: u32) -> Option<Tab> {
    if id == 1 && !visible(&app, MAIN) {
        return None;
    }
    Some(Tab { id })
}

#[tauri::command]
pub fn show_main(app: AppHandle) -> Result<(), String> {
    main(&app, None).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_quick(app: AppHandle) -> Result<(), String> {
    quick(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restart(app: AppHandle) {
    app.restart()
}
