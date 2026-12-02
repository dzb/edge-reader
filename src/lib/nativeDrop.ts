import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'

export interface NativeDropHandlers {
  onActive: (active: boolean) => void
  onDrop: (paths: string[]) => void
}

export function isTauriHost(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function isSupportedBookFile(name: string): boolean {
  return /\.(epub|pdf|txt)$/i.test(name)
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

export async function readDroppedFile(path: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_dropped_file', { path })
}

/** Subscribe to Tauri's native file drag/drop events (Finder/Explorer/Linux). */
export function listenNativeDrop(handlers: NativeDropHandlers): Promise<() => void> {
  if (!isTauriHost()) return Promise.resolve(() => {})
  let supported = false
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload
    if (payload.type === 'enter') {
      supported = payload.paths.some((path) => isSupportedBookFile(baseName(path)))
      handlers.onActive(supported)
      return
    }
    if (payload.type === 'over') {
      if (supported) handlers.onActive(true)
      return
    }
    if (payload.type === 'leave') {
      supported = false
      handlers.onActive(false)
      return
    }
    supported = false
    handlers.onActive(false)
    handlers.onDrop(payload.paths)
  })
}
