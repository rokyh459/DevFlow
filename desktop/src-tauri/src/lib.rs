//! DevFlow's desktop app: the Chrome extension's pages in windows of their own, with the parts of Chrome they use
//! (storage, messages, notifications, sign-in) given by this side. See desktop/web/chrome.ts for the other half.

mod helper;
mod identity;
mod link;
mod notify;
mod storage;
mod windows;

use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Quit from the tray: the background window first sends what waits for the backup, as the extension does when
/// Chrome closes, then the app goes.
fn quit(app: &AppHandle) {
    let _ = app.emit("app-closing", ());
    if let Some(w) = app.get_webview_window(windows::MAIN) {
        let _ = w.hide();
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        app.exit(0);
    });
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open DevFlow", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "quick", "Quick capture", true, Some("Alt+Shift+D"))?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit DevFlow", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &capture, &PredefinedMenuItem::separator(app)?, &quit_item])?;
    TrayIconBuilder::with_id(notify::TRAY)
        .icon(app.default_window_icon().cloned().expect("the app has an icon"))
        .tooltip("DevFlow")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "open" => drop(windows::main(app, None)),
            "quick" => drop(windows::quick(app)),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                let _ = windows::main(tray.app_handle(), None);
            }
        })
        .build(app)?;
    Ok(())
}

/// What a window says in its console, in the terminal too: WebKit's own tools are hard to reach on Linux.
#[tauri::command]
fn log(window: tauri::WebviewWindow, level: String, message: String) {
    eprintln!("[{}] {level}: {message}", window.label());
}

pub fn run() {
    // Started by Chrome, for the extension: only pass messages on (link.rs).
    #[cfg(unix)]
    if std::env::args().nth(1).is_some_and(|a| a.starts_with("chrome-extension://")) {
        match link::data_dir() {
            Some(dir) => link::relay(dir),
            None => return,
        }
    }
    let capture = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyD);
    let mut builder = tauri::Builder::default();
    // A second start shows the one already running. A test profile runs beside the real app.
    if windows::profile().is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = windows::main(app, None);
        }));
    }
    builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, e| {
                    if shortcut == &capture && e.state() == ShortcutState::Pressed {
                        let _ = windows::quick(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let dir = windows::data_dir(app.handle())?;
            std::fs::create_dir_all(&dir)?;
            app.manage(storage::Storage::open(dir.clone()));
            app.manage(identity::Identity::new(dir));
            app.manage(link::Link::default());
            app.manage(helper::Helper::default());
            if windows::profile().is_none() {
                link::register(app.handle());
                helper::register(app.handle());
            }
            let handle = app.handle();
            windows::background(handle)?;
            // Started at login with --hidden: only the tray.
            if !std::env::args().any(|a| a == "--hidden") {
                windows::main(handle, None)?;
            }
            tray(handle)?;
            if let Err(e) = app.global_shortcut().register(capture) {
                log::warn!("Alt+Shift+D is taken: {e}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage::storage_get,
            storage::storage_has,
            storage::storage_set,
            storage::storage_remove,
            storage::storage_clear,
            windows::contexts,
            windows::open_windows,
            windows::open_url,
            windows::tab_get,
            windows::show_main,
            windows::show_quick,
            windows::restart,
            notify::notify,
            notify::notify_clear,
            notify::set_badge,
            identity::web_auth_flow,
            identity::google_forget,
            link::link_publish,
            link::link_waiting,
            link::link_listen,
            link::link_send,
            helper::helper_open,
            helper::helper_send,
            helper::helper_close,
            log,
        ])
        .build(tauri::generate_context!())
        .expect("DevFlow couldn't start")
        .run(|app, e| {
            // Hidden windows keep the app; only Quit ends it.
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &e {
                api.prevent_exit();
            }
            if let tauri::RunEvent::Exit = e {
                app.state::<helper::Helper>().stop();
            }
        });
}
