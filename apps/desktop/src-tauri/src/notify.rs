//! chrome.notifications and the toolbar badge, for the desktop: the system's notifications, and the tray icon's
//! title and tooltip in place of the badge.

use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
pub fn notify(app: AppHandle, id: String, title: String, body: String, sticky: bool) -> Result<(), String> {
    let mut n = notify_rust::Notification::new();
    n.appname("DevFlow").summary(&title).body(&body).auto_icon();
    #[cfg(target_os = "linux")]
    {
        n.action("default", "Open");
        if sticky {
            n.timeout(notify_rust::Timeout::Never);
        }
        let handle = n.show().map_err(|e| e.to_string())?;
        // Waits for the click or the close on a thread of its own, then tells the windows, as Chrome's events do.
        std::thread::spawn(move || {
            handle.wait_for_action(|action| {
                let event = if action == "__closed" { "notification-closed" } else { "notification-clicked" };
                let _ = app.emit(event, id.clone());
            })
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        // Windows' toasts give no click back through this library; the bell and the badge still list it.
        let _ = (app, id, sticky);
        n.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Chrome takes a notification away once it is read. The system keeps its own; nothing to do here.
#[tauri::command]
pub fn notify_clear(_id: String) -> bool {
    true
}

pub const TRAY: &str = "devflow-tray";

/// The badge: a count beside the tray icon where the system shows one (Linux), and in its tooltip everywhere.
#[tauri::command]
pub fn set_badge(app: AppHandle, text: String, color: Option<String>) -> Result<(), String> {
    let _ = color;
    if let Some(tray) = app.tray_by_id(TRAY) {
        let tip = if text.is_empty() { "DevFlow".to_string() } else { format!("DevFlow · {text}") };
        tray.set_tooltip(Some(&tip)).map_err(|e| e.to_string())?;
        #[cfg(target_os = "linux")]
        tray.set_title(if text.is_empty() { None } else { Some(text.as_str()) }).map_err(|e| e.to_string())?;
    }
    if let Some(w) = app.get_webview_window(crate::windows::MAIN) {
        let _ = w.set_title(&if text.is_empty() { "DevFlow".to_string() } else { format!("DevFlow ({text})") });
    }
    Ok(())
}
