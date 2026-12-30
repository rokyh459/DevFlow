//! chrome.storage for the desktop app: `local` is kept in a file and survives restarts, `session` only in memory.
//! One copy for all of DevFlow's windows; every change is told to all of them as `storage-changed`, like
//! chrome.storage.onChanged.

use serde::Serialize;
use serde_json::{Map, Value};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, State};

pub struct Storage {
    local: Mutex<Map<String, Value>>,
    session: Mutex<Map<String, Value>>,
    file: PathBuf,
}

#[derive(Serialize, Clone)]
struct Change {
    #[serde(rename = "oldValue", skip_serializing_if = "Option::is_none")]
    old_value: Option<Value>,
    #[serde(rename = "newValue", skip_serializing_if = "Option::is_none")]
    new_value: Option<Value>,
}

#[derive(Serialize, Clone)]
struct Changed<'a> {
    area: &'a str,
    changes: Map<String, Value>,
}

impl Storage {
    pub fn open(dir: PathBuf) -> Self {
        let file = dir.join("storage-local.json");
        let local = fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice::<Map<String, Value>>(&b).ok())
            .unwrap_or_default();
        Storage { local: Mutex::new(local), session: Mutex::new(Map::new()), file }
    }

    fn area(&self, area: &str) -> Result<&Mutex<Map<String, Value>>, String> {
        match area {
            "local" => Ok(&self.local),
            "session" => Ok(&self.session),
            _ => Err(format!("No storage area named {area}.")),
        }
    }

    /// Written whole to a file next to it, then moved over it: a crash never leaves half a file.
    fn save(&self, area: &str, map: &Map<String, Value>) -> Result<(), String> {
        if area != "local" {
            return Ok(());
        }
        // It holds the sign-ins: only this user may read it.
        crate::link::write_private(&self.file, &serde_json::to_vec(map).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    /// Sets and removes keys (a `None` removes), saves, and tells every window what changed.
    pub fn apply(&self, app: &AppHandle, area: &str, items: Vec<(String, Option<Value>)>) -> Result<(), String> {
        let mut map = self.area(area)?.lock().unwrap();
        let mut changes = Map::new();
        for (key, value) in items {
            let old = match &value {
                Some(v) => map.insert(key.clone(), v.clone()),
                None => map.remove(&key),
            };
            if old == value {
                continue;
            }
            let change = Change { old_value: old, new_value: value };
            changes.insert(key, serde_json::to_value(change).unwrap());
        }
        if changes.is_empty() {
            return Ok(());
        }
        self.save(area, &map)?;
        drop(map);
        app.emit("storage-changed", Changed { area, changes }).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn storage_get(storage: State<Storage>, area: String, keys: Option<Vec<String>>) -> Result<Map<String, Value>, String> {
    let map = storage.area(&area)?.lock().unwrap();
    Ok(match keys {
        None => map.clone(),
        Some(keys) => keys.into_iter().filter_map(|k| map.get(&k).cloned().map(|v| (k, v))).collect(),
    })
}

#[tauri::command]
pub fn storage_has(storage: State<Storage>, area: String, key: String) -> Result<bool, String> {
    Ok(storage.area(&area)?.lock().unwrap().contains_key(&key))
}

#[tauri::command]
pub fn storage_set(app: AppHandle, storage: State<Storage>, area: String, items: Map<String, Value>) -> Result<(), String> {
    // chrome.storage drops undefined; JSON turns it into null, and null is a value there too.
    storage.apply(&app, &area, items.into_iter().map(|(k, v)| (k, Some(v))).collect())
}

#[tauri::command]
pub fn storage_remove(app: AppHandle, storage: State<Storage>, area: String, keys: Vec<String>) -> Result<(), String> {
    storage.apply(&app, &area, keys.into_iter().map(|k| (k, None)).collect())
}

#[tauri::command]
pub fn storage_clear(app: AppHandle, storage: State<Storage>, area: String) -> Result<(), String> {
    let keys: Vec<String> = storage.area(&area)?.lock().unwrap().keys().cloned().collect();
    storage.apply(&app, &area, keys.into_iter().map(|k| (k, None)).collect())
}
