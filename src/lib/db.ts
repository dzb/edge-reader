import { createStore, delMany, get, set } from 'idb-keyval'
import type { BookMeta, BookState, GlobalSettings } from '../types'

const store = createStore('edge-reader', 'kv')

export async function loadLibrary(): Promise<BookMeta[]> {
  const value = (await get('library', store)) as unknown
  return Array.isArray(value) ? (value as BookMeta[]) : []
}

export async function saveLibrary(books: BookMeta[]): Promise<void> {
  await set('library', books, store)
}

export async function loadGlobalSettings(): Promise<GlobalSettings | undefined> {
  return (await get('settings:global', store)) as GlobalSettings | undefined
}

export async function saveGlobalSettings(settings: GlobalSettings): Promise<void> {
  await set('settings:global', settings, store)
}

export async function getBookFile(id: string): Promise<ArrayBuffer | undefined> {
  return get(`file:${id}`, store)
}

export async function putBookFile(id: string, data: ArrayBuffer): Promise<void> {
  await set(`file:${id}`, data, store)
}

export async function getBookState(id: string): Promise<BookState | undefined> {
  return get(`state:${id}`, store)
}

export async function saveBookState(id: string, state: BookState): Promise<void> {
  await set(`state:${id}`, state, store)
}

export async function deleteBook(id: string): Promise<void> {
  // One transaction so a crash cannot leave a file without its state (or vice versa).
  await delMany([`file:${id}`, `state:${id}`], store)
}

export async function estimateUsage(): Promise<{ used: number; quota: number }> {
  if (!navigator.storage?.estimate) return { used: 0, quota: 0 }
  const e = await navigator.storage.estimate()
  return { used: e.usage ?? 0, quota: e.quota ?? 0 }
}
