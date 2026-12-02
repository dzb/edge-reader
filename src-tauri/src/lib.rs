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

const MAX_DROPPED_FILE_SIZE: u64 = 512 * 1024 * 1024;

/// Read a file selected by the OS drag-and-drop handler. Raw bytes are returned
/// through Tauri's IPC binary response path so large books do not get base64 or
/// JSON encoded on the way to the webview.
#[tauri::command]
fn read_dropped_file(path: String) -> Result<tauri::ipc::Response, String> {
  let file_path = std::path::Path::new(&path);
  if !file_path.is_file() {
    return Err("拖入的路径不是文件".into());
  }
  let extension = file_path
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| value.to_ascii_lowercase())
    .unwrap_or_default();
  if !matches!(extension.as_str(), "epub" | "pdf" | "txt") {
    return Err("只支持 EPUB、PDF 或 TXT 文件".into());
  }
  let metadata = std::fs::metadata(file_path).map_err(|error| format!("无法读取文件信息：{error}"))?;
  if metadata.len() > MAX_DROPPED_FILE_SIZE {
    return Err("文件超过 512 MB".into());
  }
  let bytes = std::fs::read(file_path).map_err(|error| format!("无法读取文件：{error}"))?;
  Ok(tauri::ipc::Response::new(bytes))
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

      // Keep Tauri's native drag/drop handler enabled on every platform. The
      // frontend listens to onDragDropEvent and reads dropped paths through the
      // read_dropped_file command; browser development still uses HTML5 DnD.
      #[cfg(target_os = "windows")]
      {
        builder = builder.data_directory(pick_webview_data_dir());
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
    .invoke_handler(tauri::generate_handler![read_dropped_file])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
