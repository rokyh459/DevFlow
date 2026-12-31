//! DevFlow on Android: Tauri shows the page. Everything the page asks of the phone goes to Kotlin (gen/android,
//! Bridge.kt), since most of it also has to work with the app closed, when none of this runs.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default().run(tauri::generate_context!()).expect("DevFlow couldn't start");
}
