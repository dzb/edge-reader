#[cfg(target_os = "windows")]
use std::path::PathBuf;
use tauri::{WebviewUrl, WebviewWindowBuilder};

/// WebView2 needs a writable directory for its profile. Try the conventional
/// per-user location first, then fall back to locations that still work when
/// the process token is restricted (portable folder, temp).
#[cfg(target_os = "windows")]
fn pick_webview_data_dir() -> PathBuf {
  let mut candidates: Vec<PathBuf> = Vec::new();
  if let Ok(v) = std::env::var("LOCALAPPDATA") {
    candidates.push(PathBuf::from(v).join("com.edgereader.desktop"));
  }
  if let Ok(v) = std::env::var("APPDATA") {
    candidates.push(PathBuf::from(v).join("com.edgereader.desktop"));
  }
  if let Some(dir) = std::env::current_exe()
    .ok()
    .and_then(|p| p.parent().map(|d| d.to_path_buf()))
  {
    candidates.push(dir.join("data"));
  }
  if let Ok(v) = std::env::var("TEMP") {
    candidates.push(PathBuf::from(v).join("EdgeReader"));
  }
  for candidate in candidates {
    if std::fs::create_dir_all(&candidate).is_ok() {
      log_startup(&format!("webview data dir: {}", candidate.display()));
      return candidate;
    }
  }
  let fallback = std::env::temp_dir().join("EdgeReader");
  let _ = std::fs::create_dir_all(&fallback);
  log_startup(&format!("webview data dir (fallback): {}", fallback.display()));
  fallback
}

#[cfg(target_os = "windows")]
fn log_startup(message: &str) {
  use std::io::Write;
  if let Some(dir) = std::env::current_exe()
    .ok()
    .and_then(|p| p.parent().map(|d| d.to_path_buf()))
  {
    if let Ok(mut file) = std::fs::OpenOptions::new()
      .create(true)
      .append(true)
      .open(dir.join("startup.log"))
    {
      let _ = writeln!(file, "{message}");
    }
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      #[allow(unused_mut)]
      let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Edge Reader")
        .inner_size(1360.0, 900.0)
        .min_inner_size(900.0, 620.0)
        .center();

      // HTML5 drag & drop is how books are imported, so keep the native
      // WebView2 drop handler out of the way.
      #[cfg(target_os = "windows")]
      {
        builder = builder
          .data_directory(pick_webview_data_dir())
          .disable_drag_drop_handler();
      }

      match builder.build() {
        Ok(_) => {}
        Err(error) => {
          #[cfg(target_os = "windows")]
          log_startup(&format!("window creation failed: {error}"));
          return Err(error.into());
        }
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
