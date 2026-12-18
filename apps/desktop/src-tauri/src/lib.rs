//! Desktop shell (stage 1): the same web app in a native window.
//!
//! WebView2 on Windows is Chromium, so WebGPU, WebCodecs and WASM threads
//! behave as in Chrome. The shell adds what a browser cannot: a single
//! instance that receives files opened from Explorer, no storage eviction
//! and a native installer, plus the organisation policy file and signed
//! updates. The native engine arrives in stage 2.

use tauri::{Emitter, Manager};

mod policy;
mod update;

/// Files passed on the command line (double-clicked `.fwproj`, "Open with").
fn file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .cloned()
        .collect()
}

#[tauri::command]
fn launch_files() -> Vec<String> {
    file_args(&std::env::args().collect::<Vec<_>>())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // A second launch (e.g. opening another file) focuses the open
            // window and hands it the files instead of starting a new app.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            let files = file_args(&argv);
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![launch_files, policy::read_policy, update::install_update])
        .run(tauri::generate_context!())
        .expect("error while running Framewright");
}

#[cfg(test)]
mod tests {
    use super::file_args;

    #[test]
    fn keeps_paths_and_drops_the_exe_and_flags() {
        let argv = vec![
            "framewright.exe".to_string(),
            "--flag".to_string(),
            "C:\\Projects\\talk.fwproj".to_string(),
        ];
        assert_eq!(file_args(&argv), vec!["C:\\Projects\\talk.fwproj".to_string()]);
    }
}
