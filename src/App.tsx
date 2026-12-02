import { useEffect, useRef, useState } from 'react'
import Library from './components/Library'
import Reader from './components/reader/Reader'
import PdfReader from './components/pdf/PdfReader'
import TooltipHost from './components/TooltipHost'
import { Icon } from './components/Icon'
import { deleteBook as dbDeleteBook, loadLibrary, putBookFile, saveLibrary } from './lib/db'
import { readEpubMeta } from './lib/epubMeta'
import { readPdfMeta } from './lib/pdf'
import type { TxtImport } from './lib/txt'
import { baseName, isSupportedBookFile, isTauriHost, listenNativeDrop, readDroppedFile } from './lib/nativeDrop'
import type { BookMeta } from './types'

interface ImportFile {
  name: string
  size?: number
  arrayBuffer: () => Promise<ArrayBuffer>
}

const MAX_IMPORT_BYTES = 256 * 1024 * 1024
const MAX_TXT_BYTES = 32 * 1024 * 1024

/** Decode, split and zip TXT off the UI thread. */
function importTxtInWorker(
  buffer: ArrayBuffer,
  name: string,
  onProgress: (percent: number, label: string) => void,
): Promise<TxtImport> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./workers/txt.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => worker.terminate()
    worker.onmessage = (event: MessageEvent) => {
      const message = event.data as
        | { type: 'progress'; percent: number; label: string }
        | { type: 'done'; meta: TxtImport['meta']; data: ArrayBuffer }
        | { type: 'error'; message: string }
      if (message.type === 'progress') onProgress(message.percent, message.label)
      else if (message.type === 'done') {
        finish()
        resolve({ meta: message.meta, data: message.data })
      } else {
        finish()
        reject(new Error(message.message))
      }
    }
    worker.onerror = (event) => {
      finish()
      reject(new Error(event.message || 'TXT 解析失败'))
    }
    worker.postMessage({ data: buffer, name }, [buffer])
  })
}

export default function App() {
  const [books, setBooks] = useState<BookMeta[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<BookMeta | null>(null)
  const [removing, setRemoving] = useState(false)
  const [nativeDragging, setNativeDragging] = useState(false)
  const cancelRemoveRef = useRef<HTMLButtonElement>(null)
  const importLock = useRef(false)
  const booksRef = useRef(books)
  booksRef.current = books
  const librarySaveTimer = useRef<number | undefined>(undefined)
  const importRef = useRef<(files: ImportFile[]) => Promise<void>>(async () => {})

  useEffect(() => {
    loadLibrary()
      .then((list) => setBooks(list))
      .catch(() => setToast('读取书架失败'))
      .finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleFiles(files: ImportFile[]) {
    if (importLock.current || busy) {
      setToast('正在导入，请稍候')
      return
    }
    importLock.current = true
    try {
      const added: BookMeta[] = []
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        if (!isSupportedBookFile(file.name)) {
          setToast(`跳过 ${file.name}：只支持 EPUB、PDF 或 TXT`)
          continue
        }
        try {
          const limit = /\.txt$/i.test(file.name) ? MAX_TXT_BYTES : MAX_IMPORT_BYTES
          if (file.size && file.size > limit) {
            setToast(`跳过 ${file.name}：文件超过 ${Math.round(limit / 1024 / 1024)} MB`)
            continue
          }
          setBusy(files.length > 1 ? `正在导入 ${i + 1}/${files.length}：${file.name}` : `正在导入：${file.name}`)
          const buffer = await file.arrayBuffer()
          const size = buffer.byteLength
          const duplicate =
            books.find((b) => b.fileName === file.name && b.size === size) ??
            added.find((b) => b.fileName === file.name && b.size === size)
          if (duplicate) {
            setToast(`《${duplicate.title}》已经在书架里了`)
            continue
          }
          let meta: BookMeta
          let stored: ArrayBuffer = buffer
          if (/\.txt$/i.test(file.name)) {
            const txt = await importTxtInWorker(buffer, file.name, (percent, label) => {
              setBusy(`${label} ${Math.round(percent * 100)}%`)
            })
            meta = txt.meta
            stored = txt.data
          } else if (/\.pdf$/i.test(file.name)) {
            meta = await readPdfMeta(buffer, file.name)
          } else {
            meta = await readEpubMeta(buffer, file.name)
          }
          await putBookFile(meta.id, stored)
          added.push(meta)
        } catch (err) {
          console.error(err)
          setToast(`无法导入 ${file.name}`)
        }
      }
      if (added.length) {
        const next = [...added, ...books]
        setBooks(next)
        await saveLibrary(next)
        setToast(added.length > 1 ? `已导入 ${added.length} 本书` : `已导入《${added[0].title}》`)
      }
    } finally {
      importLock.current = false
      setBusy(null)
    }
  }

  importRef.current = handleFiles

  useEffect(() => {
    if (openId || !isTauriHost()) {
      setNativeDragging(false)
      return
    }
    let disposed = false
    let unlisten: (() => void) | undefined
    listenNativeDrop({
      onActive: setNativeDragging,
      onDrop: (paths) => {
        const supported = paths.filter((path) => isSupportedBookFile(baseName(path)))
        if (!supported.length) {
          setToast('只支持 EPUB、PDF 或 TXT 文件')
          return
        }
        const files: ImportFile[] = supported.map((path) => ({
          name: baseName(path),
          arrayBuffer: () => readDroppedFile(path),
        }))
        void importRef.current(files)
      },
    })
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch((err) => {
        console.error(err)
        setNativeDragging(false)
      })
    return () => {
      disposed = true
      unlisten?.()
      setNativeDragging(false)
    }
  }, [openId])

  useEffect(() => {
    if (!removeTarget) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !removing) setRemoveTarget(null)
    }
    window.addEventListener('keydown', onKey)
    const focusTimer = window.setTimeout(() => cancelRemoveRef.current?.focus(), 30)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.clearTimeout(focusTimer)
    }
  }, [removeTarget, removing])

  async function confirmRemove() {
    const book = removeTarget
    if (!book || removing) return
    setRemoving(true)
    try {
      const next = books.filter((b) => b.id !== book.id)
      // Update the shelf first: an orphaned blob is recoverable, a card whose
      // file is gone is not.
      await saveLibrary(next)
      setBooks(next)
      try {
        await dbDeleteBook(book.id)
      } catch {
        /* orphan data is harmless and can be cleaned up later */
      }
      setToast('已从书架移除')
      setRemoveTarget(null)
    } catch (err) {
      console.error(err)
      setToast('移除失败，请重试')
    } finally {
      setRemoving(false)
    }
  }

  function scheduleLibrarySave() {
    window.clearTimeout(librarySaveTimer.current)
    librarySaveTimer.current = window.setTimeout(() => {
      void saveLibrary(booksRef.current).catch(() => {})
    }, 700)
  }

  function updateBook(id: string, patch: Partial<BookMeta>) {
    // Keep this updater pure: React may invoke it more than once.
    setBooks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)))
    scheduleLibrarySave()
  }

  useEffect(() => {
    const flush = () => {
      if (librarySaveTimer.current) window.clearTimeout(librarySaveTimer.current)
      librarySaveTimer.current = undefined
      void saveLibrary(booksRef.current).catch(() => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [])

  function openBook(book: BookMeta) {
    updateBook(book.id, { lastOpenedAt: Date.now() })
    setOpenId(book.id)
  }

  const openBookMeta = books.find((b) => b.id === openId)

  return (
    <div className="app">
      {loaded && !openBookMeta && (
        <Library
          books={books}
          busy={busy}
          nativeDragging={nativeDragging}
          onOpen={openBook}
          onRemove={setRemoveTarget}
          onFiles={handleFiles}
        />
      )}
      {openBookMeta && (openBookMeta.kind ?? 'epub') === 'pdf' && (
        <PdfReader
          meta={openBookMeta}
          onBack={() => setOpenId(null)}
          onMetaChange={(patch) => updateBook(openBookMeta.id, patch)}
        />
      )}
      {openBookMeta && (openBookMeta.kind ?? 'epub') !== 'pdf' && (
        <Reader
          meta={openBookMeta}
          onBack={() => setOpenId(null)}
          onMetaChange={(patch) => updateBook(openBookMeta.id, patch)}
        />
      )}
      {!loaded && (
        <div className="boot">
          <span className="spinner" />
          <p>正在整理书架…</p>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      {removeTarget && (
        <div className="confirm-backdrop" onMouseDown={() => !removing && setRemoveTarget(null)}>
          <div
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remove-book-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="confirm-icon">
              <Icon name="trash" size={22} />
            </div>
            <h2 id="remove-book-title">从书架移除？</h2>
            <p className="confirm-book-title">{removeTarget.title}</p>
            <p className="confirm-warning">书签、高亮和墨迹会一起删除，此操作无法撤销。</p>
            <div className="confirm-actions">
              <button
                ref={cancelRemoveRef}
                className="btn"
                autoFocus
                onClick={() => setRemoveTarget(null)}
                disabled={removing}
              >
                取消
              </button>
              <button className="btn danger" onClick={() => void confirmRemove()} disabled={removing}>
                {removing ? <span className="spinner small" /> : <Icon name="trash" size={15} />}
                {removing ? '正在移除…' : '移除'}
              </button>
            </div>
          </div>
        </div>
      )}
      <TooltipHost />
    </div>
  )
}
