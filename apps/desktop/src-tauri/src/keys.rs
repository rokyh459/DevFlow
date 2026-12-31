//! The keys that work in any program. Which ones is the person's choice (Settings, Shortcuts): kept with the app's other
//! settings by apps/desktop/web/chrome.ts, which gives them to this side at every start.

use std::{collections::HashMap, sync::Mutex};
use tauri::{menu::MenuItem, AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::windows;

/// What quick capture has until something else is chosen.
pub const CAPTURE: &str = "Alt+Shift+D";
const QUICK: &str = "quick-capture";

#[derive(Default)]
pub struct Keys {
    set: Mutex<HashMap<String, Shortcut>>,
    /// The tray's line for quick capture, which shows its keys.
    shown: Mutex<Option<MenuItem<Wry>>>,
}

impl Keys {
    pub fn show_in(&self, item: MenuItem<Wry>) {
        *self.shown.lock().unwrap() = Some(item);
    }
}

/// Before the pages have loaded and said what was chosen.
pub fn start(app: &AppHandle) {
    if let Err(e) = set_shortcut(app.clone(), QUICK.into(), CAPTURE.into()) {
        log::warn!("{e}");
    }
}

/// Gives a command other keys, or none for an empty text. When they can't be had, it keeps the ones it has.
#[tauri::command]
pub fn set_shortcut(app: AppHandle, name: String, keys: String) -> Result<(), String> {
    let next = match keys.as_str() {
        "" => None,
        k => Some(k.parse::<Shortcut>().map_err(|_| format!("{k} can’t be used outside DevFlow."))?),
    };
    let state = app.state::<Keys>();
    let mut set = state.set.lock().unwrap();
    let before = set.get(&name).copied();
    if before != next {
        if let Some(s) = next {
            if set.values().any(|v| *v == s) {
                return Err(format!("{keys} is the other one already."));
            }
            app.global_shortcut().register(s).map_err(|_| format!("Another program has {keys}, or the system keeps it."))?;
            set.insert(name.clone(), s);
        } else {
            set.remove(&name);
        }
        if let Some(b) = before {
            let _ = app.global_shortcut().unregister(b);
        }
    }
    if name == QUICK {
        if let Some(item) = state.shown.lock().unwrap().as_ref() {
            let _ = item.set_accelerator((!keys.is_empty()).then_some(keys.as_str()));
        }
    }
    Ok(())
}

/// Quick capture opens from here; anything else is for the background window, as Chrome tells its worker.
pub fn pressed(app: &AppHandle, shortcut: &Shortcut) {
    let name = app.state::<Keys>().set.lock().unwrap().iter().find(|(_, s)| *s == shortcut).map(|(n, _)| n.clone());
    match name.as_deref() {
        Some(QUICK) => drop(windows::quick(app)),
        Some(n) => drop(app.emit("command", n)),
        None => {}
    }
}
