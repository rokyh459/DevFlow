//! The helper that reaches databases, caches, object storage and Docker (packages/devflow-chrome-mcp), which comes
//! with the app together with a Node.js to run it (scripts/build-desktop.mjs).
//!
//! It is used twice. Each start of the app sets it up for the browsers (`register`), so the extension has it without
//! anyone running an installer. And the app's own pages have one of their own (`helper_open`), which speaks to the
//! background window as Chrome's would to the extension: each message is its length, then JSON.

use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
};
use tauri::{AppHandle, Emitter, Manager, State};

struct Running {
    id: u32,
    child: Child,
    /// Written by a thread of its own, so a busy helper never holds up a window.
    messages: mpsc::Sender<Vec<u8>>,
}
#[derive(Default)]
pub struct Helper {
    now: Mutex<Option<Running>>,
}

impl Helper {
    pub fn stop(&self) {
        if let Some(mut r) = self.now.lock().unwrap().take() {
            let _ = r.child.kill();
            let _ = r.child.wait();
        }
    }
}

/// Node.js running the helper. A build without it (`tauri dev`) uses the one set up on this computer, if there is one.
fn command(app: &AppHandle) -> Option<Command> {
    let dir = app.path().resource_dir().ok()?.join("db");
    let (node, script) = (dir.join("node"), dir.join("helper/bin/devflow-mcp.js"));
    let mut c = if node.is_file() && script.is_file() {
        let mut c = Command::new(node);
        c.arg(script);
        c
    } else {
        let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)?;
        let node = home.join(".devflow/devflow-mcp-host");
        if !node.is_file() {
            return None;
        }
        Command::new(node)
    };
    // An AppImage points programs at libraries of its own, which are wrong for what the helper runs (docker, pg_dump).
    for name in ["LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME", "PYTHONPATH", "GTK_PATH", "GDK_PIXBUF_MODULE_FILE", "GIO_MODULE_DIR", "GIO_EXTRA_MODULES", "GSETTINGS_SCHEMA_DIR"] {
        c.env_remove(name);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no console window
    }
    Some(c)
}

/// Sets the helper up for every browser here. It keeps a newer one that is there already.
pub fn register(app: &AppHandle) {
    if !app.path().resource_dir().is_ok_and(|d| d.join("db/node").is_file()) {
        return;
    }
    let Some(mut c) = command(app) else { return };
    std::thread::spawn(move || match c.args(["install", "--from-app"]).stdin(Stdio::null()).output() {
        Ok(o) if o.status.success() => {}
        Ok(o) => eprintln!("The helper wasn't set up: {}", String::from_utf8_lossy(&o.stderr)),
        Err(e) => eprintln!("The helper wasn't set up: {e}"),
    });
}

fn tell(app: &AppHandle, id: u32, kind: &str, message: Option<Value>) {
    let _ = app.emit_to(crate::windows::BACKGROUND, "helper", json!({ "id": id, "kind": kind, "message": message }));
}

/// Starts one for the background window, in place of one that runs. `id` is the window's name for it.
#[tauri::command]
pub fn helper_open(app: AppHandle, helper: State<Helper>, id: u32) -> Result<(), String> {
    helper.stop();
    let mut child = command(&app)
        .ok_or("not found")?
        .args(["host", "--no-agents"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| e.to_string())?;
    let (mut input, mut output) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
    let (messages, queue) = mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        for m in queue {
            if input.write_all(&(m.len() as u32).to_ne_bytes()).and_then(|_| input.write_all(&m)).and_then(|_| input.flush()).is_err() {
                break;
            }
        }
    });
    *helper.now.lock().unwrap() = Some(Running { id, child, messages });
    std::thread::spawn(move || {
        let mut size = [0u8; 4];
        while output.read_exact(&mut size).is_ok() {
            let mut body = vec![0u8; u32::from_ne_bytes(size) as usize];
            if output.read_exact(&mut body).is_err() {
                break;
            }
            if let Ok(m) = serde_json::from_slice(&body) {
                tell(&app, id, "message", Some(m));
            }
        }
        tell(&app, id, "close", None);
    });
    Ok(())
}

#[tauri::command]
pub fn helper_send(helper: State<Helper>, id: u32, message: Value) {
    if let Some(r) = helper.now.lock().unwrap().as_ref().filter(|r| r.id == id) {
        let _ = r.messages.send(message.to_string().into_bytes());
    }
}

#[tauri::command]
pub fn helper_close(helper: State<Helper>, id: u32) {
    if helper.now.lock().unwrap().as_ref().is_some_and(|r| r.id == id) {
        helper.stop();
    }
}
