//! The link with the Chrome extension, so one sign-in serves both (the rules are in packages/core/src/link).
//!
//! Chrome talks to programs on the computer by starting them itself, so it starts this same program a second time,
//! as a relay (`relay`): it passes messages between the extension (on stdin and stdout, Chrome's native messaging)
//! and the app (a socket only this user can open). It stays while the app isn't running, keeps the extension's last
//! word for it in a file, and gives the extension the app's, so a sign-in gets across without both being open.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// What the app last told, for a relay to pass on while the app isn't running.
const FROM_APP: &str = "link-from-app.json";
/// What the extension last told while the app wasn't running.
const FROM_EXTENSION: &str = "link-from-extension.json";

/// Sign-ins go through these files: only this user may read them, from the moment they exist.
pub fn write_private(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = file.with_extension(format!("{}.tmp", std::process::id()));
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(&tmp)?.write_all(bytes)?;
    std::fs::rename(&tmp, file)
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    crate::windows::data_dir(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn link_publish(app: AppHandle, state: Value) -> Result<(), String> {
    write_private(&dir(&app)?.join(FROM_APP), state.to_string().as_bytes()).map_err(|e| e.to_string())
}

/// What the extension said while the app wasn't running. `done` forgets it: it has been taken in.
#[tauri::command]
pub fn link_waiting(app: AppHandle, done: bool) -> Result<Option<Value>, String> {
    let file = dir(&app)?.join(FROM_EXTENSION);
    if done {
        let _ = std::fs::remove_file(file);
        return Ok(None);
    }
    Ok(std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()))
}

#[cfg(unix)]
pub use unix::*;

#[cfg(unix)]
mod unix {
    use super::*;
    use std::{
        collections::HashMap,
        io::{BufRead, BufReader, Read, Write},
        os::unix::{
            fs::PermissionsExt,
            net::{UnixListener, UnixStream},
        },
        sync::{
            atomic::{AtomicU32, Ordering},
            Arc, Mutex,
        },
        time::Duration,
    };
    use tauri::{Emitter, State};

    const SOCKET: &str = "link.sock";
    /// Chrome takes no bigger message from a program.
    const MAX: usize = 1_000_000;

    /* ── In the app ── */

    /// Written by a thread of its own: Chrome may take its time, and the windows don't wait for it.
    struct Relay {
        stream: UnixStream,
        lines: std::sync::mpsc::Sender<String>,
    }
    #[derive(Default)]
    pub struct Link {
        relays: Arc<Mutex<HashMap<u32, Relay>>>,
        listening: Mutex<bool>,
    }
    static NEXT: AtomicU32 = AtomicU32::new(1);

    fn tell(app: &AppHandle, conn: u32, kind: &str, message: Option<Value>) {
        let _ = app.emit_to(crate::windows::BACKGROUND, "link", json!({ "conn": conn, "kind": kind, "message": message }));
    }

    /// The background window is ready to hear from relays. Called again when that window reloads: relays connected
    /// before then are let go, and come back by themselves.
    #[tauri::command]
    pub fn link_listen(app: AppHandle, link: State<Link>) -> Result<(), String> {
        for (_, r) in link.relays.lock().unwrap().drain() {
            let _ = r.stream.shutdown(std::net::Shutdown::Both);
        }
        let mut listening = link.listening.lock().unwrap();
        if *listening {
            return Ok(());
        }
        let path = dir(&app)?.join(SOCKET);
        if UnixStream::connect(&path).is_ok() {
            return Err("Another DevFlow has the link.".into());
        }
        let _ = std::fs::remove_file(&path);
        let listener = UnixListener::bind(&path).map_err(|e| e.to_string())?;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
        *listening = true;
        let relays = link.relays.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let conn = NEXT.fetch_add(1, Ordering::Relaxed);
                let (Ok(read), Ok(mut write)) = (stream.try_clone(), stream.try_clone()) else { continue };
                let (lines, queue) = std::sync::mpsc::channel::<String>();
                std::thread::spawn(move || {
                    for line in queue {
                        if write.write_all(line.as_bytes()).is_err() {
                            break;
                        }
                    }
                });
                relays.lock().unwrap().insert(conn, Relay { stream, lines });
                let (app, relays) = (app.clone(), relays.clone());
                std::thread::spawn(move || {
                    tell(&app, conn, "open", None);
                    for line in BufReader::new(read).lines().map_while(Result::ok) {
                        if let Ok(m) = serde_json::from_str(&line) {
                            tell(&app, conn, "message", Some(m));
                        }
                    }
                    relays.lock().unwrap().remove(&conn);
                    tell(&app, conn, "close", None);
                });
            }
        });
        Ok(())
    }

    #[tauri::command]
    pub fn link_send(link: State<Link>, conn: u32, message: Value) {
        if let Some(r) = link.relays.lock().unwrap().get(&conn) {
            let _ = r.lines.send(format!("{message}\n"));
        }
    }

    /* ── As the relay Chrome starts ── */

    fn to_chrome(message: &Value) {
        let body = message.to_string();
        if body.len() > MAX {
            return;
        }
        let mut out = std::io::stdout().lock();
        let _ = out.write_all(&(body.len() as u32).to_ne_bytes()).and_then(|_| out.write_all(body.as_bytes())).and_then(|_| out.flush());
    }

    /// Nobody writes to the terminal here: stdout is Chrome's.
    pub fn relay(dir: PathBuf) -> ! {
        #[derive(Default)]
        struct Shared {
            app: Option<UnixStream>,
            /// The extension's sign-ins, told again to an app that starts later.
            last: Option<Value>,
        }
        let shared = Arc::new(Mutex::new(Shared::default()));
        let keep = |dir: &Path, m: &Value| {
            let _ = std::fs::create_dir_all(dir);
            let _ = write_private(&dir.join(FROM_EXTENSION), m.to_string().as_bytes());
        };
        {
            let (shared, dir) = (shared.clone(), dir.clone());
            std::thread::spawn(move || {
                let mut input = std::io::stdin().lock();
                let mut size = [0u8; 4];
                while input.read_exact(&mut size).is_ok() {
                    let mut body = vec![0u8; u32::from_ne_bytes(size) as usize];
                    if input.read_exact(&mut body).is_err() {
                        break;
                    }
                    let Ok(m) = serde_json::from_slice::<Value>(&body) else { continue };
                    let mut s = shared.lock().unwrap();
                    let sent = s.app.as_mut().is_some_and(|a| a.write_all(format!("{m}\n").as_bytes()).is_ok());
                    if m["type"] == "state" {
                        if !sent {
                            keep(&dir, &m);
                        }
                        s.last = Some(m);
                    }
                }
                std::process::exit(0); // Chrome or the extension went away
            });
        }
        let mut told = false;
        loop {
            if let Ok(stream) = UnixStream::connect(dir.join(SOCKET)) {
                if let Ok(read) = stream.try_clone() {
                    {
                        let mut s = shared.lock().unwrap();
                        let mut stream = stream;
                        if let Some(m) = &s.last {
                            let _ = stream.write_all(format!("{m}\n").as_bytes());
                        }
                        s.app = Some(stream);
                    }
                    told = true;
                    to_chrome(&json!({ "type": "app", "up": true }));
                    for line in BufReader::new(read).lines().map_while(Result::ok) {
                        if let Ok(m) = serde_json::from_str(&line) {
                            to_chrome(&m);
                        }
                    }
                    shared.lock().unwrap().app = None;
                    to_chrome(&json!({ "type": "app", "up": false }));
                }
            }
            if !told {
                told = true;
                let state = std::fs::read(dir.join(FROM_APP)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
                to_chrome(&state.unwrap_or_else(|| json!({ "type": "state", "items": {} })));
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }

    /* ── Telling Chrome about the relay ── */

    /// DevFlow's extension (its ID follows from the key in scripts/lib/extension-keys.mjs). No other may start the relay.
    const EXTENSION: &str = "chrome-extension://kfdgjlelbchnjeakddeobnobocoologa/";

    /// Each installed Chromium browser keeps a list of the programs extensions may start.
    pub fn register(app: &AppHandle) {
        // An AppImage runs from a mount that changes; the file itself stays.
        let Some(program) = std::env::var_os("APPIMAGE").map(PathBuf::from).or_else(|| std::env::current_exe().ok()) else { return };
        let Ok(config) = app.path().config_dir() else { return };
        let manifest = json!({
            "name": "com.devflow.desktop", "description": "Connects the DevFlow extension to the DevFlow app",
            "path": program, "type": "stdio", "allowed_origins": [EXTENSION],
        });
        let text = serde_json::to_vec_pretty(&manifest).unwrap();
        for browser in ["google-chrome", "google-chrome-beta", "google-chrome-unstable", "chromium", "BraveSoftware/Brave-Browser", "microsoft-edge", "vivaldi"] {
            let data = config.join(browser);
            if !data.is_dir() {
                continue;
            }
            let hosts = data.join("NativeMessagingHosts");
            let file = hosts.join("com.devflow.desktop.json");
            if std::fs::read(&file).ok().as_deref() != Some(&text) {
                let _ = std::fs::create_dir_all(&hosts).and_then(|_| std::fs::write(&file, &text));
            }
        }
    }

    /// The app's data folder, worked out without the app.
    pub fn data_dir() -> Option<PathBuf> {
        let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")))?;
        let base = base.join("app.devflow.desktop");
        Some(match crate::windows::profile() {
            Some(p) => base.join("profiles").join(p),
            None => base,
        })
    }
}

/// Windows needs a named pipe and the registry instead; until then the app there has its own sign-ins.
#[cfg(not(unix))]
mod other {
    use super::*;
    #[derive(Default)]
    pub struct Link;
    #[tauri::command]
    pub fn link_listen() {}
    #[tauri::command]
    pub fn link_send(conn: u32, message: Value) {
        let _ = (conn, message);
    }
    pub fn register(_app: &AppHandle) {}
}
#[cfg(not(unix))]
pub use other::*;
