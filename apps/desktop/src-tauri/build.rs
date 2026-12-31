/// The Google "Desktop app" client is built in from apps/desktop/google-client.env (kept out of git) when it is there:
/// DEVFLOW_GOOGLE_CLIENT_ID=… and DEVFLOW_GOOGLE_CLIENT_SECRET=…, one per line.
fn main() {
    let file = std::path::Path::new("../google-client.env");
    println!("cargo:rerun-if-changed={}", file.display());
    println!("cargo:rerun-if-env-changed=DEVFLOW_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=DEVFLOW_GOOGLE_CLIENT_SECRET");
    if let Ok(text) = std::fs::read_to_string(file) {
        for line in text.lines().map(str::trim).filter(|l| !l.starts_with('#')) {
            if let Some((k, v)) = line.split_once('=') {
                let (k, v) = (k.trim(), v.trim().trim_matches('"'));
                if (k == "DEVFLOW_GOOGLE_CLIENT_ID" || k == "DEVFLOW_GOOGLE_CLIENT_SECRET") && std::env::var(k).is_err() {
                    println!("cargo:rustc-env={k}={v}");
                }
            }
        }
    }
    tauri_build::build()
}
