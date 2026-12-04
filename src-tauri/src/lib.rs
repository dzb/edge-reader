#[cfg(target_os = "windows")]
use std::path::{Path, PathBuf};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const MAX_DROPPED_FILE_SIZE: u64 = 512 * 1024 * 1024;

#[cfg(target_os = "windows")]
fn exe_dir() -> Option<PathBuf> {
  std::env::current_exe()
    .ok()
    .and_then(|path| path.parent().map(|dir| dir.to_path_buf()))
}

/// The chosen profile directory is remembered in `data-dir.txt` next to the
/// executable so that a later launch never silently switches to another
/// profile (which would look like the whole library disappeared).
#[cfg(target_os = "windows")]
fn pointer_path() -> Option<PathBuf> {
  exe_dir().map(|dir| dir.join("data-dir.txt"))
}

#[cfg(target_os = "windows")]
fn read_pointer() -> Option<PathBuf> {
  let text = std::fs::read_to_string(pointer_path()?).ok()?;
  let trimmed = text.trim();
  if trimmed.is_empty() {
    None
  } else {
    Some(PathBuf::from(trimmed))
  }
}

#[cfg(target_os = "windows")]
fn write_pointer(path: &Path) {
  if let Some(pointer) = pointer_path() {
    let _ = std::fs::write(pointer, path.display().to_string());
  }
}

#[cfg(target_os = "windows")]
fn log_startup(message: &str) {
  use std::io::Write;
  let stamp = std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  let line = format!("[{stamp}] v{} {message}\n", env!("CARGO_PKG_VERSION"));
  let targets = exe_dir()
    .into_iter()
    .chain(std::env::var_os("TEMP").map(|t| PathBuf::from(t).join("EdgeReader")));
  for dir in targets {
    let _ = std::fs::create_dir_all(&dir);
    let Ok(mut file) = std::fs::OpenOptions::new()
      .create(true)
      .append(true)
      .open(dir.join("startup.log"))
    else {
      continue;
    };
    if file.write_all(line.as_bytes()).is_ok() {
      return;
    }
  }
}

/// A directory is only useful if we can actually create a file inside it;
/// `create_dir_all` succeeds on an existing but read-only directory.
#[cfg(target_os = "windows")]
fn ensure_writable(dir: &Path) -> bool {
  if std::fs::create_dir_all(dir).is_err() {
    return false;
  }
  let probe = dir.join(".write-probe");
  match std::fs::write(&probe, b"probe") {
    Ok(()) => {
      let _ = std::fs::remove_file(probe);
      true
    }
    Err(_) => false,
  }
}

#[cfg(target_os = "windows")]
fn candidate_dirs() -> Vec<PathBuf> {
  let mut candidates: Vec<PathBuf> = Vec::new();
  let mut push = |path: PathBuf| {
    if !candidates.iter().any(|existing| existing == &path) {
      candidates.push(path);
    }
  };

  if let Some(remembered) = read_pointer() {
    push(remembered);
  }
  for variable in ["LOCALAPPDATA", "APPDATA"] {
    if let Some(value) = std::env::var_os(variable).filter(|value| !value.is_empty()) {
      push(PathBuf::from(value).join("com.edgereader.desktop"));
    }
  }
  if let Some(dir) = exe_dir() {
    push(dir.join("data"));
  }
  if let Some(value) = std::env::var_os("TEMP").filter(|value| !value.is_empty()) {
    push(PathBuf::from(value).join("EdgeReader"));
  }
  candidates
}

#[cfg(target_os = "windows")]
fn show_fatal_error(message: &str) {
  use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
  let wide = |text: &str| -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
  };
  let caption = wide("Edge Reader");
  let body = wide(message);
  unsafe {
    MessageBoxW(
      std::ptr::null_mut(),
      body.as_ptr(),
      caption.as_ptr(),
      MB_OK | MB_ICONERROR,
    );
  }
}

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

fn build_window(app: &mut tauri::App) -> tauri::Result<()> {
  #[cfg(target_os = "windows")]
  {
    let candidates = candidate_dirs();
    let mut last_error: Option<tauri::Error> = None;
    for candidate in candidates {
      if !ensure_writable(&candidate) {
        log_startup(&format!(
          "skip webview data dir (not writable): {}",
          candidate.display()
        ));
        continue;
      }
      let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Edge Reader")
        .inner_size(1360.0, 900.0)
        .min_inner_size(900.0, 620.0)
        .center()
        .data_directory(candidate.clone())
        .build();
      match window {
        Ok(_) => {
          write_pointer(&candidate);
          log_startup(&format!("webview data dir: {}", candidate.display()));
          return Ok(());
        }
        Err(error) => {
          log_startup(&format!(
            "webview init failed in {}: {error}",
            candidate.display()
          ));
          last_error = Some(error);
        }
      }
    }
    let message = last_error
      .map(|error| error.to_string())
      .unwrap_or_else(|| "没有找到可写的数据目录".into());
    log_startup(&format!("all webview data dirs failed: {message}"));
    show_fatal_error(&format!(
      "Edge Reader 无法启动 WebView2。\n\n{message}\n\n详情见 exe 同目录的 startup.log。"
    ));
    std::process::exit(1);
  }

  #[cfg(not(target_os = "windows"))]
  {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
      .title("Edge Reader")
      .inner_size(1360.0, 900.0)
      .min_inner_size(900.0, 620.0)
      .center()
      .build()?;
    Ok(())
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      // Double-clicking the icon again should focus the existing window
      // instead of opening a second one over the same profile.
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
      }
    }))
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      build_window(app)?;
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![read_dropped_file])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
