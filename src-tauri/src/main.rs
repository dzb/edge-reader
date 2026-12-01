// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  // WebView2 stores its profile under %LOCALAPPDATA%\<identifier>. A few
  // Windows machines refuse to let the WebView2 process create that top-level
  // folder, which aborts startup with "access denied"; create it up front.
  // macOS uses WKWebView's own sandboxed data store, so no setup is needed.
  #[cfg(target_os = "windows")]
  if let Ok(local) = std::env::var("LOCALAPPDATA") {
    let _ = std::fs::create_dir_all(std::path::Path::new(&local).join("com.edgereader.desktop"));
  }
  app_lib::run();
}
