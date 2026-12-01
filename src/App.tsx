import { useEffect, useRef, useState } from 'react'
import Library from './components/Library'
import Reader from './components/reader/Reader'
import PdfReader from './components/pdf/PdfReader'
import TooltipHost from './components/TooltipHost'
import { Icon } from './components/Icon'
import { deleteBook as dbDeleteBook, loadLibrary, putBookFile, saveLibrary } from './lib/db'
import { readEpubMeta } from './lib/epubMeta'
import { readPdfMeta } from './lib/pdf'
import type { BookMeta } from './types'

export default function App() {
  const [books, setBooks] = useState<BookMeta[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<BookMeta | null>(null)
  const [removing, setRemoving] = useState(false)
  const cancelRemoveRef = useRef<HTMLButtonElement>(null)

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

  async function handleFiles(files: File[]) {
    if (busy) {
      setToast('正在导入，请稍候')
      return
    }
    const added: BookMeta[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (!/\.(epub|pdf)$/i.test(file.name)) {
        setToast(`跳过 ${file.name}：只支持 EPUB 或 PDF`)
        continue
      }
      const duplicate =
        books.find((b) => b.fileName === file.name && b.size === file.size) ??
        added.find((b) => b.fileName === file.name && b.size === file.size)
      if (duplicate) {
        setToast(`《${duplicate.title}》已经在书架里了`)
        continue
      }
      try {
        setBusy(files.length > 1 ? `正在导入 ${i + 1}/${files.length}：${file.name}` : `正在导入：${file.name}`)
        const buffer = await file.arrayBuffer()
        const meta = /\.pdf$/i.test(file.name)
          ? await readPdfMeta(buffer, file.name)
          : await readEpubMeta(buffer, file.name)
        await putBookFile(meta.id, buffer)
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
    setBusy(null)
  }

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
      await dbDeleteBook(book.id)
      const next = books.filter((b) => b.id !== book.id)
      setBooks(next)
      await saveLibrary(next)
      setToast('已从书架移除')
      setRemoveTarget(null)
    } catch (err) {
      console.error(err)
      setToast('移除失败，请重试')
    } finally {
      setRemoving(false)
    }
  }

  function updateBook(id: string, patch: Partial<BookMeta>) {
    setBooks((prev) => {
      const next = prev.map((b) => (b.id === id ? { ...b, ...patch } : b))
      saveLibrary(next).catch(() => {})
      return next
    })
  }

  function openBook(book: BookMeta) {
    updateBook(book.id, { lastOpenedAt: Date.now() })
    setOpenId(book.id)
  }

  const openBookMeta = books.find((b) => b.id === openId)

  return (
    <div className="app">
      {loaded && !openBookMeta && (
        <Library books={books} busy={busy} onOpen={openBook} onRemove={setRemoveTarget} onFiles={handleFiles} />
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
