/** True when the app is running inside a Tauri webview. */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * Toggle fullscreen in the current host.
 *
 * WKWebView on macOS does not reliably implement the element Fullscreen API,
 * so inside Tauri we ask the native window to enter macOS fullscreen instead.
 * The browser fallback keeps `pnpm dev` and the static-server launcher working.
 */
export async function toggleFullscreen(): Promise<void> {
  if (isTauriRuntime()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const appWindow = getCurrentWindow()
    await appWindow.setFullscreen(!(await appWindow.isFullscreen()))
    return
  }

  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  if (!document.documentElement.requestFullscreen) {
    throw new Error('Fullscreen is not supported by this browser')
  }
  await document.documentElement.requestFullscreen()
}
