import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import 'pdfjs-dist/web/pdf_viewer.css'
import type { BookMeta, InkStroke, PdfBookmark, PdfHighlight, PdfState } from '../../types'
import { EMPTY_BOOK_STATE } from '../../types'
import { getBookFile, getBookState, loadGlobalSettings, saveBookState } from '../../lib/db'
import { openPdf, pageText, type PDFDocument, type PDFTask } from '../../lib/pdf'
import { PALETTES, paletteVars } from '../../lib/theme'
import { clamp, debounce, pct, relTime, uid } from '../../lib/util'
import { HIGHLIGHT_COLORS, PEN_COLORS, modernizeHighlightColor } from '../../lib/colors'
import { shortcutLabel } from '../../lib/platform'
import { toggleFullscreen as toggleNativeFullscreen } from '../../lib/fullscreen'
import { Icon } from '../Icon'
import InkToolbar, { type InkTool } from '../reader/InkToolbar'
import ReadAloudBar from '../reader/ReadAloudBar'
import SelectionToolbar from '../reader/SelectionToolbar'
import NotesPanel from '../reader/NotesPanel'
import PdfPageView, { type PdfSelection } from './PdfPageView'

const PAGE_GAP = 18
const STAGE_PAD = 28
const EMPTY_INK: InkStroke[] = []

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Persisted state can be truncated, stale or hand-edited; never trust its shape. */
function normalizePdfState(raw: unknown): PdfState {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<PdfState>
  const ink: Record<number, InkStroke[]> = {}
  if (source.ink && typeof source.ink === 'object') {
    for (const [key, value] of Object.entries(source.ink)) {
      const pageNumber = Number(key)
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || !Array.isArray(value)) continue
      const strokes = value.filter(
        (stroke): stroke is InkStroke =>
          !!stroke &&
          typeof stroke === 'object' &&
          Array.isArray(stroke.points) &&
          stroke.points.length >= 2 &&
          stroke.points.every(isNumber),
      )
      if (strokes.length) ink[pageNumber] = strokes
    }
  }
  const highlights = Array.isArray(source.highlights)
    ? source.highlights.filter(
        (highlight): highlight is PdfHighlight =>
          !!highlight &&
          typeof highlight === 'object' &&
          Number.isInteger(highlight.page) &&
          Array.isArray(highlight.rects) &&
          highlight.rects.length > 0 &&
          highlight.rects.every((rect) => !!rect && isNumber(rect.x) && isNumber(rect.y) && isNumber(rect.w) && isNumber(rect.h)),
      )
    : []
  const upgradedHighlights = highlights.map((highlight) => ({
    ...highlight,
    color: modernizeHighlightColor(highlight.color),
  }))
  const bookmarks = Array.isArray(source.bookmarks)
    ? source.bookmarks.filter(
        (bookmark): bookmark is PdfBookmark =>
          !!bookmark && typeof bookmark === 'object' && typeof bookmark.id === 'string' && Number.isInteger(bookmark.page),
      )
    : []
  return {
    page: Number.isInteger(source.page) && (source.page ?? 0) > 0 ? source.page : undefined,
    scale: isNumber(source.scale) ? clamp(source.scale, 0.2, 5) : undefined,
    fit: source.fit === 'width' || source.fit === 'page' || source.fit === 'custom' ? source.fit : 'page',
    spread: source.spread === 'single' ? 'single' : 'double',
    mode: source.mode === 'continuous' ? 'continuous' : 'paged',
    ink,
    highlights: upgradedHighlights,
    bookmarks,
  }
}

interface Props {
  meta: BookMeta
  onBack: () => void
  onMetaChange: (patch: Partial<BookMeta>) => void
}

interface OutlineItem {
  title: string
  page: number
  depth: number
}

interface SearchHit {
  page: number
  count: number
  snippet: string
}

interface View {
  pages: number[]
}

export default function PdfReader({ meta, onBack, onMetaChange }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const docRef = useRef<PDFDocument | null>(null)
  const taskRef = useRef<PDFTask | null>(null)
  const textCache = useRef<Map<number, string>>(new Map())
  const pageInputFocused = useRef(false)
  const selectingRef = useRef(false)
  const syncPageRef = useRef<() => void>(() => {})
  const metaChangeRef = useRef(onMetaChange)
  metaChangeRef.current = onMetaChange

  const [doc, setDoc] = useState<PDFDocument | null>(null)
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([])
  const [loading, setLoading] = useState('正在打开 PDF…')
  const [error, setError] = useState<string | null>(null)

  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [spread, setSpread] = useState<'single' | 'double'>('double')
  const [fit, setFit] = useState<'width' | 'page' | 'custom'>('page')
  const [scale, setScale] = useState(1)
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 })
  const [zoomEditing, setZoomEditing] = useState(false)
  const [zoomInput, setZoomInput] = useState('')
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
  const zoomMenuRef = useRef<HTMLDivElement>(null)
  const [sliding, setSliding] = useState(false)
  const [mode, setMode] = useState<'paged' | 'continuous'>('paged')

  const [ink, setInk] = useState<Record<number, InkStroke[]>>({})
  const [highlights, setHighlights] = useState<PdfHighlight[]>([])
  const [bookmarks, setBookmarks] = useState<PdfBookmark[]>([])
  const [inkActive, setInkActive] = useState(false)
  const [inkTool, setInkTool] = useState<InkTool>('pen')
  const [inkColor, setInkColor] = useState(PEN_COLORS[1])
  const [inkWidth, setInkWidth] = useState(2.2)

  const [panel, setPanel] = useState<null | 'outline' | 'search' | 'notes'>(null)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [outline, setOutline] = useState<OutlineItem[]>([])
  const [outlineTab, setOutlineTab] = useState<'toc' | 'marks'>('toc')
  const [selection, setSelection] = useState<PdfSelection | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchHits, setSearchHits] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchProgress, setSearchProgress] = useState(0)

  const [ttsActive, setTtsActive] = useState(false)
  const [ttsPaused, setTtsPaused] = useState(false)
  const [ttsRate, setTtsRate] = useState(1)
  const [ttsVoice, setTtsVoice] = useState('')
  const [ttsVoices, setTtsVoices] = useState<SpeechSynthesisVoice[]>([])
  const [ttsText, setTtsText] = useState('')

  const [toast, setToast] = useState<string | null>(null)

  const numPages = doc?.numPages ?? 0
  const palette = PALETTES.light

  const displaySize = useCallback((index: number) => sizes[index] ?? sizes[0] ?? { w: 0, h: 0 }, [sizes])

  // A two-page spread must remain at the same readable scale as a single page,
  // instead of being squeezed to half-width. If the stage cannot hold two full
  // pages at that scale, fall back to single even when double was requested.
  const currentPageSize = useMemo(() => {
    if (!sizes.length) return null
    const index = clamp(page - 1, 0, sizes.length - 1)
    const size = displaySize(index)
    return size.w > 0 && size.h > 0 ? size : null
  }, [sizes, page, displaySize])

  const effectiveSpread = useMemo<'single' | 'double'>(() => {
    if (spread === 'single' || !currentPageSize || !stageSize.w || !stageSize.h) return 'single'
    const availableHeight = Math.max(1, stageSize.h - STAGE_PAD * 2 - 36)
    const perPageWidth = Math.max(1, (stageSize.w - STAGE_PAD * 2 - PAGE_GAP) / 2)
    const referenceScale =
      fit === 'width'
        ? perPageWidth / Math.max(1, currentPageSize.w)
        : fit === 'page'
          ? availableHeight / currentPageSize.h
          : scale
    const requiredWidth = currentPageSize.w * referenceScale * 2 + PAGE_GAP + STAGE_PAD * 2
    return stageSize.w >= requiredWidth ? 'double' : 'single'
  }, [spread, currentPageSize, stageSize, fit, scale])

  // Page layout: double-page mode keeps the cover alone, then pairs 2-3, 4-5…
  const views = useMemo<View[]>(() => {
    if (!numPages) return []
    if (effectiveSpread === 'single') return Array.from({ length: numPages }, (_, i) => ({ pages: [i + 1] }))
    const list: View[] = [{ pages: [1] }]
    for (let p = 2; p <= numPages; p += 2) {
      list.push({ pages: p + 1 <= numPages ? [p, p + 1] : [p] })
    }
    return list
  }, [numPages, effectiveSpread])

  const viewIndex = useMemo(() => {
    if (!views.length) return 0
    const idx = views.findIndex((v) => v.pages.includes(page))
    return idx < 0 ? 0 : idx
  }, [views, page])

  const activeView = views[viewIndex]
  const viewWidth = stageSize.w
  const pageCountLabel =
    mode === 'continuous'
      ? String(page)
      : activeView
        ? activeView.pages.length > 1
          ? `${activeView.pages[0]}–${activeView.pages[activeView.pages.length - 1]}`
          : String(activeView.pages[0])
        : '—'

  // --------------------------------------------------------------- bookmarks
  const bookmarked = useMemo(() => bookmarks.some((b) => b.page === page), [bookmarks, page])

  const toggleBookmark = useCallback(() => {
    if (!numPages) return
    const existing = bookmarks.find((b) => b.page === page)
    if (existing) {
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id))
      setToast('已移除书签')
      return
    }
    const label =
      mode === 'paged' && activeView && activeView.pages.length > 1
        ? `第 ${activeView.pages[0]}–${activeView.pages[activeView.pages.length - 1]} 页`
        : `第 ${page} 页`
    const bookmark: PdfBookmark = { id: uid(), page, label, createdAt: Date.now() }
    setBookmarks((prev) => [...prev, bookmark].sort((a, b) => a.page - b.page))
    setToast('已添加书签')
  }, [numPages, bookmarks, page, mode, activeView])

  function removeBookmark(id: string) {
    setBookmarks((prev) => prev.filter((b) => b.id !== id))
  }

  // ------------------------------------------------------------- persistence
  const lastPdfStateRef = useRef<{ state: PdfState; progress: number } | null>(null)
  const persist = useMemo(
    () =>
      debounce((state: PdfState, progress: number) => {
        saveBookState(meta.id, {
          ...EMPTY_BOOK_STATE,
          location: String(state.page ?? 1),
          progress,
          pdf: state,
        }).catch(() => {})
      }, 400),
    [meta.id],
  )

  useEffect(() => {
    if (!doc) return
    const state: PdfState = { page, scale, fit, spread, mode, ink, highlights, bookmarks }
    const progress = numPages ? page / numPages : 0
    lastPdfStateRef.current = { state, progress }
    persist(state, progress)
    metaChangeRef.current({
      progress: numPages ? page / numPages : 0,
      location: String(page),
      lastOpenedAt: Date.now(),
    })
  }, [doc, page, scale, fit, spread, mode, ink, highlights, bookmarks, numPages, persist])

  useEffect(() => {
    const flush = () => {
      const last = lastPdfStateRef.current
      if (last) persist.flush(last.state, last.progress)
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
  }, [persist])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (panel !== 'notes') setEditingNoteId(null)
  }, [panel])

  // --------------------------------------------------------------- document
  useEffect(() => {
    let disposed = false
    ;(async () => {
      try {
        setLoading('正在打开 PDF…')
        const file = await getBookFile(meta.id)
        if (!file) throw new Error('没有找到这个 PDF 文件')
        const stored = (await getBookState(meta.id)) ?? EMPTY_BOOK_STATE
        const pdfState: PdfState = normalizePdfState(stored.pdf)
        setInk(pdfState.ink)
        setHighlights(pdfState.highlights)
        setBookmarks(pdfState.bookmarks ?? [])
        if (pdfState.fit) setFit(pdfState.fit)
        if (pdfState.scale) setScale(pdfState.scale)
        if (pdfState.spread) setSpread(pdfState.spread)
        if (pdfState.mode) setMode(pdfState.mode)
        if (!stored.pdf) {
          // New document: fall back to the global view defaults (double page,
          // fit page) so the first open always shows whole pages.
          try {
            const global = await loadGlobalSettings()
            if (global?.pdf) {
              setMode(global.pdf.mode)
              setSpread(global.pdf.spread)
              setFit(global.pdf.fit)
            }
          } catch {
            /* keep built-in defaults */
          }
        }

        const { doc: d, task } = await openPdf(file)
        if (disposed) {
          await task.destroy()
          return
        }
        taskRef.current = task
        docRef.current = d
        setDoc(d)
        setLoading('正在打开 PDF…')

        // Show the first page immediately and measure the rest in the
        // background; a 600-page book should not wait for 600 round-trips.
        const initial: { w: number; h: number }[] = new Array(d.numPages)
        try {
          const firstPage = await d.getPage(1)
          const firstViewport = firstPage.getViewport({ scale: 1 })
          initial[0] = { w: firstViewport.width, h: firstViewport.height }
        } catch {
          initial[0] = { w: 595, h: 842 }
        }
        if (disposed) return
        setSizes(initial.slice())
        const initialPage = clamp(Number(stored.location) || pdfState.page || 1, 1, d.numPages)
        setPage(initialPage)
        setPageInput(String(initialPage))
        setLoading('')

        void (async () => {
          const measured = initial.slice()
          const batchSize = 12
          for (let start = 2; start <= d.numPages; start += batchSize) {
            if (disposed) return
            const end = Math.min(d.numPages, start + batchSize - 1)
            try {
              const batch = await Promise.all(
                Array.from({ length: end - start + 1 }, (_, offset) => d.getPage(start + offset)),
              )
              batch.forEach((pdfPage, offset) => {
                const viewport = pdfPage.getViewport({ scale: 1 })
                measured[start - 1 + offset] = { w: viewport.width, h: viewport.height }
              })
              if (!disposed) setSizes(measured.slice())
            } catch {
              /* skip pages that cannot be measured */
            }
          }
          if (disposed) return

          try {
            const raw = await d.getOutline()
            if (raw?.length) {
              const items: OutlineItem[] = []
              const walk = async (nodes: any[], depth: number) => {
                for (const node of nodes) {
                  let target: number | null = null
                  try {
                    let dest = node.dest
                    if (typeof dest === 'string') dest = await d.getDestination(dest)
                    if (Array.isArray(dest) && dest[0]) {
                      target = (await d.getPageIndex(dest[0])) + 1
                    }
                  } catch {
                    target = null
                  }
                  if (target) items.push({ title: String(node.title || '未命名'), page: target, depth })
                  if (node.items?.length) await walk(node.items, depth + 1)
                }
              }
              await walk(raw, 0)
              if (!disposed) setOutline(items)
            }
          } catch {
            /* outline is optional */
          }
        })()
      } catch (e: any) {
        console.error(e)
        if (!disposed) {
          setError(e?.message || '无法打开这个 PDF')
          setLoading('')
        }
      }
    })()
    return () => {
      disposed = true
      textCache.current.clear()
      try {
        void taskRef.current?.destroy()
      } catch {
        /* ignore */
      }
      taskRef.current = null
      docRef.current = null
      setDoc(null)
    }
  }, [meta.id])

  // ------------------------------------------------------------ stage size
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const update = () => setStageSize({ w: stage.clientWidth, h: stage.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(stage)
    return () => ro.disconnect()
  }, [])

  // ----------------------------------------------------------- fit scale
  useEffect(() => {
    if (!sizes.length || fit === 'custom' || !stageSize.w) return
    const base = displaySize(0)
    if (!base.w || !base.h) return
    const perPageWidth =
      mode === 'continuous'
        ? stageSize.w - STAGE_PAD * 2
        : effectiveSpread === 'double' && numPages > 1
          ? (stageSize.w - STAGE_PAD * 2 - PAGE_GAP) / 2
          : stageSize.w - STAGE_PAD * 2
    const fitWidth = perPageWidth / base.w
    const fitPage = Math.min(fitWidth, (stageSize.h - STAGE_PAD * 2 - 36) / base.h)
    const next = clamp(fit === 'width' ? fitWidth : fitPage, 0.2, 5)
    setScale(next)
  }, [sizes, fit, stageSize, effectiveSpread, numPages, mode, displaySize])

  // Keep the current page inside the (possibly re-paired) view after a mode change.
  useEffect(() => {
    if (!views.length) return
    const p = viewIndex >= 0 ? page : 1
    const match = views.findIndex((v) => v.pages.includes(p))
    if (match < 0 && views[0]) setPage(views[0].pages[0])
  }, [views, page, viewIndex])

  // ------------------------------------------------------- continuous mode
  const contRefs = useRef<Array<HTMLDivElement | null>>([])
  const scrollRaf = useRef(0)

  const scrollToPageInstant = useCallback((target: number) => {
    const stage = stageRef.current
    const el = contRefs.current[target - 1]
    if (!stage || !el) return
    const top = el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop
    stage.scrollTop = Math.max(0, top - 12)
  }, [])

  const syncContinuousPage = useCallback(() => {
    if (mode !== 'continuous') return
    const stage = stageRef.current
    if (!stage) return
    const anchor = stage.scrollTop + stage.clientHeight * 0.35
    let idx = 0
    for (let i = 0; i < contRefs.current.length; i++) {
      const el = contRefs.current[i]
      if (!el) continue
      const top = el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop
      if (top <= anchor) idx = i
    }
    const next = idx + 1
    if (next !== page) setPage(next)
    if (!pageInputFocused.current) setPageInput(String(next))
  }, [mode, page])
  syncPageRef.current = syncContinuousPage

  useEffect(() => {
    const endSelection = () => {
      selectingRef.current = false
      requestAnimationFrame(() => syncPageRef.current())
    }
    window.addEventListener('mouseup', endSelection)
    window.addEventListener('pointerup', endSelection)
    return () => {
      window.removeEventListener('mouseup', endSelection)
      window.removeEventListener('pointerup', endSelection)
    }
  }, [])

  const onStageScroll = useCallback(() => {
    if (mode !== 'continuous') return
    // Do not update page/visible-page state while the user is dragging a text
    // selection. A vertical drag can auto-scroll the stage; changing page state
    // here re-renders page shells under the selection and causes flashing.
    if (selectingRef.current) {
      if (selection) setSelection(null)
      return
    }
    if (selection) {
      setSelection(null)
      window.getSelection()?.removeAllRanges()
    }
    if (scrollRaf.current) return
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0
      syncContinuousPage()
    })
  }, [mode, selection, syncContinuousPage])

  // Switching views should keep the reader on the same page.
  useEffect(() => {
    if (!sizes.length) return
    if (mode === 'continuous') {
      const t = window.setTimeout(() => scrollToPageInstant(page), 60)
      return () => window.clearTimeout(t)
    }
    if (stageRef.current) stageRef.current.scrollTop = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, sizes.length])

  // -------------------------------------------------------------- turning
  const slideTimer = useRef<number | undefined>(undefined)
  const applyView = useCallback(
    (next: number) => {
      setSelection(null)
      window.getSelection()?.removeAllRanges()
      setPage(views[next].pages[0])
      setPageInput(String(views[next].pages[0]))
      if (stageRef.current) stageRef.current.scrollTop = 0
    },
    [views],
  )
  const goToView = useCallback(
    (target: number, smooth = true) => {
      if (!views.length) return
      const next = clamp(target, 0, views.length - 1)
      if (next === viewIndex && views[next]?.pages.includes(page)) return
      window.clearTimeout(slideTimer.current)

      if (smooth) {
        setSliding(true)
        slideTimer.current = window.setTimeout(() => setSliding(false), 560)
      } else {
        setSliding(false)
      }
      applyView(next)
    },
    [views, viewIndex, page, applyView],
  )

  const goToPage = useCallback(
    (n: number, smooth = true) => {
      const target = clamp(Math.round(n), 1, numPages || 1)
      if (mode === 'continuous') {
        setPage(target)
        setPageInput(String(target))
        const stage = stageRef.current
        const el = contRefs.current[target - 1]
        if (stage && el) {
          const top = el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop
          // Very long jumps must not animate through hundreds of pages.
          const far = Math.abs(target - page) > 2
          stage.scrollTo({ top: Math.max(0, top - 12), behavior: smooth && !far ? 'smooth' : 'auto' })
        }
        return
      }
      if (!views.length) return
      const idx = views.findIndex((v) => v.pages.includes(target))
      const resolved = idx < 0 ? 0 : idx
      // Long jumps (outline, search) should land instantly instead of sliding
      // through hundreds of spreads.
      const far = Math.abs(resolved - viewIndex) > 2
      goToView(resolved, smooth && !far)
      const first = views[resolved]?.pages[0]
      if (first) setPageInput(String(first))
    },
    [views, numPages, goToView, viewIndex, mode, page],
  )

  const stepView = useCallback(
    (delta: number) => {
      if (mode === 'continuous') {
        goToPage(page + delta)
        return
      }
      goToView(viewIndex + delta)
    },
    [mode, page, goToPage, goToView, viewIndex],
  )

  // --------------------------------------------------------------- zooming
  function chooseZoomPreset(value: 'page' | 'width' | number) {
    setZoomMenuOpen(false)
    if (value === 'page') {
      setFit('page')
      return
    }
    if (value === 'width') {
      setFit('width')
      return
    }
    setFit('custom')
    setScale(clamp(value / 75, 0.2, 5))
  }

  function applyZoomInput() {
    const value = Number(zoomInput)
    if (!Number.isFinite(value) || value <= 0) return
    setFit('custom')
    setScale(clamp(value / 75, 0.2, 5))
  }

  function zoom(delta: 1 | -1) {
    setFit('custom')
    setSelection(null)
    window.getSelection()?.removeAllRanges()
    setScale((s) => clamp(Number((s * (delta > 0 ? 1.15 : 1 / 1.15)).toFixed(3)), 0.2, 5))
  }

  useEffect(() => {
    if (!zoomMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!zoomMenuRef.current?.contains(event.target as Node)) setZoomMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [zoomMenuOpen])

  // ------------------------------------------------------------- shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.key === 'Escape') {
        if (zoomMenuOpen) setZoomMenuOpen(false)
        else if (panel) setPanel(null)
        else if (inkActive) setInkActive(false)
        else if (selection) setSelection(null)
        return
      }
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'BUTTON' || el.isContentEditable)) {
        if (e.key === 'Enter') (el as HTMLInputElement).blur()
        return
      }
      const key = e.key
      const lower = key.toLowerCase()
      const primary = e.ctrlKey || e.metaKey
      if (primary && lower === 'f') {
        e.preventDefault()
        setPanel('search')
        return
      }
      if (primary && (key === '+' || key === '=' || key === '-')) {
        e.preventDefault()
        zoom(key === '-' ? -1 : 1)
        return
      }
      // Leave other Command/Control/Alt combinations to the host.
      if (primary || e.altKey) return
      if (mode === 'continuous' && (key === 'ArrowDown' || key === 'ArrowUp')) {
        e.preventDefault()
        stepView(key === 'ArrowDown' ? 1 : -1)
      } else if (key === 'ArrowRight' || key === 'PageDown' || (key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        stepView(1)
      } else if (key === 'ArrowLeft' || key === 'PageUp' || (key === ' ' && e.shiftKey)) {
        e.preventDefault()
        stepView(-1)
      } else if (key === 'Home') {
        e.preventDefault()
        if (mode === 'continuous') goToPage(1)
        else goToView(0)
      } else if (key === 'End') {
        e.preventDefault()
        if (mode === 'continuous') goToPage(numPages)
        else goToView(views.length - 1)
      } else if (key === '+' || key === '=') {
        e.preventDefault()
        zoom(1)
      } else if (key === '-') {
        e.preventDefault()
        zoom(-1)
      } else if (key === 'Escape') {
        if (panel) setPanel(null)
        else if (inkActive) setInkActive(false)
        else if (selection) setSelection(null)
      } else if (lower === 'b') {
        toggleBookmark()
      } else if (lower === 'f') {
        void toggleFullscreen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, inkActive, selection, stepView, goToView, views.length, mode, goToPage, numPages, toggleBookmark, zoomMenuOpen])

  async function toggleFullscreen() {
    try {
      await toggleNativeFullscreen()
    } catch {
      /* Fullscreen may be unavailable in the current host. */
    }
  }

  // ------------------------------------------------------------------- ink
  function commitInk(pageNumber: number, strokes: InkStroke[]) {
    setInk((prev) => {
      const next = { ...prev }
      if (strokes.length) next[pageNumber] = strokes
      else delete next[pageNumber]
      return next
    })
  }

  // ------------------------------------------------------------- highlights
  function addHighlight(color: string) {
    const sel = selection
    if (!sel) return
    const highlight: PdfHighlight = {
      id: uid(),
      page: sel.page,
      rects: sel.rects,
      color,
      text: sel.text.slice(0, 500),
      createdAt: Date.now(),
    }
    setHighlights((prev) => [highlight, ...prev])
    setSelection(null)
    window.getSelection()?.removeAllRanges()
    setToast('已高亮所选文字')
  }

  function saveHighlightNote(id: string, note: string, color: string) {
    setHighlights((prev) =>
      prev.map((highlight) =>
        highlight.id === id
          ? { ...highlight, color, note: note || undefined, noteUpdatedAt: Date.now() }
          : highlight,
      ),
    )
    setToast(note ? '笔记已保存' : '已保存高亮')
  }

  function openNote(id: string) {
    setSelection(null)
    window.getSelection()?.removeAllRanges()
    setInkActive(false)
    setEditingNoteId(id)
    setPanel('notes')
  }

  async function copySelection() {
    if (!selection) return
    try {
      await navigator.clipboard.writeText(selection.text)
      setToast('已复制')
    } catch {
      setToast('复制失败')
    }
    setSelection(null)
  }

  function removeHighlight(id: string) {
    setEditingNoteId((current) => (current === id ? null : current))
    setHighlights((prev) => prev.filter((h) => h.id !== id))
  }

  // ------------------------------------------------------------------ search
  const searchToken = useRef(0)
  const cancelSearch = () => {
    searchToken.current += 1
    setSearching(false)
  }
  useEffect(() => () => { searchToken.current += 1 }, [])
  async function runSearch(query: string) {
    const d = docRef.current
    const q = query.trim()
    if (!d || !q) {
      setSearchHits([])
      return
    }
    const token = ++searchToken.current
    setSearchQuery(q)
    setSearching(true)
    setSearchProgress(0)
    setSearchHits([])
    const hits: SearchHit[] = []
    const needle = q.normalize('NFKC').toLowerCase()
    let processed = 0
    let cursor = 0
    const total = d.numPages
    const scanPage = async (i: number) => {
      try {
        let text = textCache.current.get(i)
        if (text === undefined) {
          text = await pageText(d, i)
          textCache.current.set(i, text)
        }
        const lower = text.toLowerCase()
        let count = 0
        let from = 0
        let at = lower.indexOf(needle, from)
        let firstAt = -1
        while (at !== -1) {
          if (count === 0) firstAt = at
          count++
          from = at + needle.length
          at = lower.indexOf(needle, from)
          if (count > 200) break
        }
        if (count) {
          const start = Math.max(0, firstAt - 26)
          hits.push({
            page: i,
            count,
            snippet: (start > 0 ? '…' : '') + text.slice(start, firstAt + q.length + 42) + '…',
          })
        }
      } catch {
        /* skip unreadable page */
      }
      processed++
      if (processed % 8 === 0) setSearchProgress(Math.round((processed / total) * 100))
    }
    const worker = async () => {
      while (true) {
        if (token !== searchToken.current) return
        const idx = cursor++
        if (idx >= total) return
        await scanPage(idx + 1)
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    if (token !== searchToken.current) return
    hits.sort((a, b) => a.page - b.page)
    setSearchHits(hits.slice(0, 200))
    setSearching(false)
    setSearchProgress(100)
  }

  function jumpToHit(hit: SearchHit) {
    setPanel(null)
    setSearchQuery(searchInput)
    goToPage(hit.page)
    // The target page renders asynchronously; wait for its text layer, then
    // bring the matching line into view and flash it.
    let attempts = 0
    const reveal = () => {
      const span = document.querySelector<HTMLElement>(`.pdf-page[data-page="${hit.page}"] .pdf-hit`)
      if (!span) {
        if (attempts++ < 12) window.setTimeout(reveal, 180)
        return
      }
      if (mode === 'continuous') span.scrollIntoView({ block: 'center', behavior: 'smooth' })
      span.classList.add('pdf-hit-active')
      window.setTimeout(() => span.classList.remove('pdf-hit-active'), 1600)
    }
    window.setTimeout(reveal, 220)
  }

  // -------------------------------------------------------------- read aloud
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null
  const ttsRef = useRef({
    queue: [] as string[],
    index: 0,
    token: 0,
    active: false,
    paused: false,
    page: 1,
    rate: 1,
    voice: '',
    voices: [] as SpeechSynthesisVoice[],
    emptyStreak: 0,
  })

  useEffect(() => {
    if (!synth) return
    const load = () => {
      const list = synth.getVoices()
      ttsRef.current.voices = list
      setTtsVoices(list)
      if (!ttsRef.current.voice && list.length) {
        const score = (v: SpeechSynthesisVoice) => {
          const id = `${v.lang} ${v.name}`
          let s = 0
          if (/zh[-_]?CN|zh[-_]?Hans/i.test(v.lang)) s += 6
          else if (/^zh/i.test(v.lang)) s += 2
          if (/xiaoxiao|yunxi|huihui|yaoyao|natural/i.test(v.name)) s += 3
          if (/cantonese|zh[-_]HK|粵/i.test(id)) s -= 6
          return s
        }
        const best = list.reduce((a, b) => (score(b) > score(a) ? b : a), list[0])
        ttsRef.current.voice = best.voiceURI
        setTtsVoice(best.voiceURI)
      }
    }
    load()
    synth.onvoiceschanged = load
    return () => {
      if (synth) synth.onvoiceschanged = null
    }
  }, [synth])

  const stopTts = useCallback(() => {
    ttsRef.current.active = false
    ttsRef.current.token++
    setTtsActive(false)
    setTtsPaused(false)
    setTtsText('')
    try {
      synth?.cancel()
    } catch {
      /* ignore */
    }
  }, [synth])

  useEffect(() => () => stopTts(), [stopTts])

  async function speakPage(pageNumber: number) {
    const d = docRef.current
    if (!d || !ttsRef.current.active) return
    let text = textCache.current.get(pageNumber)
    if (text === undefined) {
      text = await pageText(d, pageNumber)
      textCache.current.set(pageNumber, text)
    }
    const sentences = text.match(/[^。！？!?；;\n]+[。！？!?；;]?/g)?.map((s) => s.trim()).filter(Boolean) ?? []
    ttsRef.current.page = pageNumber
    if (!sentences.length) {
      // Scanned PDFs have no text layer. Advancing automatically would flip
      // through the whole document in a few seconds.
      const t = ttsRef.current
      t.queue = []
      t.emptyStreak += 1
      if (t.emptyStreak >= 2 || pageNumber >= numPages) {
        stopTts()
        setToast('这一页没有可朗读的文字')
        return
      }
      goToPage(pageNumber + 1, false)
      window.setTimeout(() => {
        if (t.active) void speakPage(pageNumber + 1)
      }, 350)
      return
    }
    ttsRef.current.emptyStreak = 0
    ttsRef.current.queue = sentences
    ttsRef.current.index = 0
    speakAt(0)
  }

  function speakAt(index: number) {
    const t = ttsRef.current
    if (!t.active || !synth) return
    if (index >= t.queue.length) {
      const next = t.page + 1
      if (next > (docRef.current?.numPages ?? 0)) {
        stopTts()
        return
      }
      t.page = next
      goToPage(next, false)
      t.active = true
      t.token++
      window.setTimeout(() => {
        if (t.active) void speakPage(next)
      }, 350)
      return
    }
    t.index = index
    const sentence = t.queue[index]
    setTtsText(sentence)
    const token = ++t.token
    const utter = new SpeechSynthesisUtterance(sentence)
    utter.lang = /[\u4e00-\u9fff]/.test(sentence) ? 'zh-CN' : 'en-US'
    utter.rate = t.rate
    const voice = t.voices.find((v) => v.voiceURI === t.voice)
    if (voice) utter.voice = voice
    utter.onend = () => {
      if (token !== t.token || !t.active) return
      speakAt(index + 1)
    }
    utter.onerror = () => {
      if (token !== t.token || !t.active) return
      speakAt(index + 1)
    }
    try {
      // Do not cancel here: WebKit can drop an utterance queued in the same
      // tick as cancel(). Interruptions are handled by stopTts/rate/voice.
      synth.speak(utter)
    } catch {
      speakAt(index + 1)
    }
  }

  function startTts() {
    if (!synth) return
    const t = ttsRef.current
    t.active = true
    t.paused = false
    t.page = page
    setTtsActive(true)
    setTtsPaused(false)
    void speakPage(page)
  }

  function pauseTts() {
    if (!ttsRef.current.active) return
    ttsRef.current.paused = true
    setTtsPaused(true)
    synth?.pause()
  }

  function resumeTts() {
    const t = ttsRef.current
    t.paused = false
    setTtsPaused(false)
    if (t.active && !t.queue.length) {
      void speakPage(t.page)
      return
    }
    synth?.resume()
  }

  function restartSpeech() {
    const t = ttsRef.current
    t.token++
    try {
      synth?.cancel()
    } catch {
      /* ignore */
    }
    const index = t.index
    // WebKit drops an utterance queued in the same tick as cancel().
    window.setTimeout(() => {
      if (t.active && !t.paused) speakAt(index)
    }, 40)
  }

  function changeTtsRate(rate: number) {
    ttsRef.current.rate = rate
    setTtsRate(rate)
    if (ttsRef.current.active && !ttsRef.current.paused) restartSpeech()
  }

  function changeTtsVoice(uri: string) {
    ttsRef.current.voice = uri
    setTtsVoice(uri)
    if (ttsRef.current.active && !ttsRef.current.paused) restartSpeech()
  }

  // If the reader navigates while read-aloud is active, follow the new page.
  // Auto-advance sets ttsRef.page before changing the page, so this effect does
  // not duplicate the scheduled continuation above.
  useEffect(() => {
    const t = ttsRef.current
    if (!t.active || t.page === page) return
    t.token++
    t.page = page
    t.queue = []
    t.index = 0
    setTtsText('')
    try {
      synth?.cancel()
    } catch {
      /* ignore */
    }
    if (t.paused) return
    const timer = window.setTimeout(() => {
      if (t.active) void speakPage(page)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [page, synth])

  // ------------------------------------------------------------------ render
  const pageWidth = displaySize(0).w * scale
  const pageHeight = displaySize(0).h * scale
  const trackWidth = viewWidth * views.length
  const inkCount = ink[page]?.length ?? 0
  const noteItems = useMemo(
    () =>
      highlights.map((highlight) => ({
        id: highlight.id,
        quote: highlight.text,
        color: highlight.color,
        note: highlight.note,
        meta: `第 ${highlight.page} 页 · ${relTime(highlight.createdAt)}`,
        createdAt: highlight.createdAt,
        updatedAt: highlight.noteUpdatedAt,
      })),
    [highlights],
  )

  const renderPageShell = (
    pageNumber: number,
    visible: boolean,
    ref?: (el: HTMLDivElement | null) => void,
  ) => {
    const size = displaySize(pageNumber - 1)
    return (
      <div
        className="pdf-page-shell"
        key={pageNumber}
        ref={ref}
        style={{
          width: `${Math.max(1, size.w * scale)}px`,
          height: `${Math.max(1, size.h * scale)}px`,
        }}
      >
        {doc && visible ? (
          <PdfPageView
            pdf={doc}
            pageNumber={pageNumber}
            width={size.w * scale}
            height={size.h * scale}
            scale={scale}
            visible={visible}
            inkActive={inkActive}
            inkTool={inkTool}
            inkColor={inkColor}
            inkWidth={inkWidth}
            strokes={ink[pageNumber] ?? EMPTY_INK}
            highlights={highlights.filter((h) => h.page === pageNumber)}
            selected={selection?.page === pageNumber ? selection : null}
            searchQuery={searchQuery}
            ttsText={ttsText}
            onInkCommit={commitInk}
            onSelect={(sel) => setSelection(sel)}
            onSelectingChange={(active) => {
              selectingRef.current = active
              if (active) setSelection(null)
              else requestAnimationFrame(() => syncPageRef.current())
            }}
            onNote={openNote}
            onVisiblePage={() => {}}
          />
        ) : (
          <div className="pdf-placeholder">{pageNumber}</div>
        )}
      </div>
    )
  }

  return (
    <div className="pdf-reader" style={paletteVars(palette) as CSSProperties}>
      {error ? (
        <div className="reader-error">
          <Icon name="book" size={48} />
          <h2>打不开这个 PDF</h2>
          <p>{error}</p>
          <button className="btn primary" onClick={onBack}>
            返回书架
          </button>
        </div>
      ) : (
        <>
          <header className="pdf-topbar">
            <button className="icon-btn" onClick={onBack} title="返回书架" aria-label="返回书架">
              <Icon name="back" />
            </button>
            <div className="pdf-doc">
              {meta.cover ? <img src={meta.cover} alt="" /> : null}
              <div className="pdf-doc-text">
                <div className="pdf-title">{meta.title}</div>
                <div className="pdf-sub">{doc ? `PDF · ${numPages} 页` : '正在打开…'}</div>
              </div>
            </div>

            <div className="pdf-tools">
              <div className="pdf-pagebox">
                <input
                  value={pageInput}
                  inputMode="numeric"
                  onFocus={() => {
                    pageInputFocused.current = true
                  }}
                  onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
                  onBlur={() => {
                    pageInputFocused.current = false
                    goToPage(Number(pageInput) || page)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      ;(e.target as HTMLInputElement).blur()
                    }
                  }}
                  aria-label="页码"
                />
                <span>/ {numPages || '—'}</span>
              </div>

              <div className="pdf-zoom">
                <button className="icon-btn" onClick={() => zoom(-1)} title={`缩小 (${shortcutLabel('-')})`} aria-label="缩小">
                  <Icon name="zoom-out" size={18} />
                </button>
                <input
                  className="pdf-zoom-input"
                  value={zoomEditing ? zoomInput : `${Math.round(scale * 75)}%`}
                  inputMode="numeric"
                  aria-label="缩放百分比"
                  title="输入百分比后回车；100% 为实际大小"
                  onFocus={(event) => {
                    setZoomEditing(true)
                    setZoomInput(String(Math.round(scale * 75)))
                    event.currentTarget.select()
                  }}
                  onChange={(event) => setZoomInput(event.target.value.replace(/[^\d]/g, ''))}
                  onBlur={() => {
                    applyZoomInput()
                    setZoomEditing(false)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                />
                <button
                  className={`icon-btn pdf-zoom-caret ${zoomMenuOpen ? 'on' : ''}`}
                  onClick={() => setZoomMenuOpen((open) => !open)}
                  title="预设缩放"
                  aria-label="预设缩放"
                  aria-haspopup="menu"
                  aria-expanded={zoomMenuOpen}
                >
                  <Icon name="chevron-down" size={14} />
                </button>
                <button className="icon-btn" onClick={() => zoom(1)} title={`放大 (${shortcutLabel('+')})`} aria-label="放大">
                  <Icon name="zoom-in" size={18} />
                </button>
                {zoomMenuOpen && (
                  <div className="pdf-zoom-menu" ref={zoomMenuRef} role="menu">
                    <button
                      className={fit === 'page' ? 'active' : ''}
                      onClick={() => chooseZoomPreset('page')}
                      role="menuitem"
                    >
                      适合页面
                    </button>
                    <button
                      className={fit === 'width' ? 'active' : ''}
                      onClick={() => chooseZoomPreset('width')}
                      role="menuitem"
                    >
                      适合宽度
                    </button>
                    <i className="sep" />
                    {[50, 75, 100, 125, 150, 200].map((value) => (
                      <button
                        key={value}
                        className={fit === 'custom' && Math.round(scale * 75) === value ? 'active' : ''}
                        onClick={() => chooseZoomPreset(value)}
                        role="menuitem"
                      >
                        {value}%
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                className={`icon-btn ${fit === 'width' ? 'on' : ''}`}
                onClick={() => setFit('width')}
                title="适合宽度"
                aria-label="适合宽度"
              >
                <Icon name="fit-width" size={18} />
              </button>
              <button
                className={`icon-btn ${fit === 'page' ? 'on' : ''}`}
                onClick={() => setFit('page')}
                title="适合页面"
                aria-label="适合页面"
              >
                <Icon name="fit-page" size={18} />
              </button>
              <span className="pdf-sep" />
              <button
                className={`icon-btn ${mode === 'paged' && effectiveSpread === 'single' ? 'on' : ''}`}
                onClick={() => {
                  setMode('paged')
                  setSpread('single')
                  setFit('page')
                }}
                title="单页视图"
                aria-label="单页视图"
              >
                <Icon name="view-single" size={18} />
              </button>
              <button
                className={`icon-btn ${mode === 'paged' && effectiveSpread === 'double' ? 'on' : ''}`}
                onClick={() => {
                  setMode('paged')
                  setSpread('double')
                  setFit('page')
                }}
                title="自适应双页（宽度不足时自动单页）"
                aria-label="自适应双页"
              >
                <Icon name="view-double" size={18} />
              </button>
              <button
                className={`icon-btn ${mode === 'continuous' ? 'on' : ''}`}
                onClick={() => {
                  setMode('continuous')
                  setFit('width')
                }}
                title="连续滚动"
                aria-label="连续滚动"
              >
                <Icon name="view-continuous" size={18} />
              </button>

              <span className="pdf-sep" />

              <button
                className={`icon-btn ${panel === 'search' ? 'on' : ''}`}
                onClick={() => {
                  if (panel === 'search') cancelSearch()
                  setPanel((p) => (p === 'search' ? null : 'search'))
                }}
                title={`搜索 (${shortcutLabel('F')})`}
                aria-label="搜索"
              >
                <Icon name="search" />
              </button>
              <button
                className={`icon-btn ${ttsActive ? 'on' : ''}`}
                onClick={() => (ttsActive ? stopTts() : startTts())}
                title="朗读"
                aria-label="朗读"
              >
                <Icon name="read" />
              </button>
              <button
                className={`icon-btn ${bookmarked ? 'on' : ''}`}
                onClick={toggleBookmark}
                title="书签 (B)"
                aria-label="书签"
              >
                <Icon name="bookmark" filled={bookmarked} />
              </button>
              <button
                className={`icon-btn ${inkActive ? 'on' : ''}`}
                onClick={() => {
                  setInkActive((v) => !v)
                  setPanel(null)
                }}
                title="墨迹批注"
                aria-label="墨迹批注"
              >
                <Icon name="pen" />
              </button>
              <button
                className={`icon-btn ${panel === 'notes' ? 'on' : ''}`}
                onClick={() => {
                  if (panel === 'notes') {
                    setPanel(null)
                    setEditingNoteId(null)
                  } else {
                    setEditingNoteId(null)
                    setPanel('notes')
                  }
                }}
                title="阅读笔记"
                aria-label="阅读笔记"
              >
                <Icon name="note" />
              </button>
              <button
                className={`icon-btn ${panel === 'outline' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'outline' ? null : 'outline'))}
                title="书签与目录"
                aria-label="书签与目录"
              >
                <Icon name="toc" />
              </button>
              <button className="icon-btn" onClick={toggleFullscreen} title="全屏 (F)" aria-label="全屏">
                <Icon name="fullscreen" />
              </button>
            </div>
          </header>

          <div className={`pdf-stage ${mode === 'continuous' ? 'is-continuous' : ''}`} ref={stageRef} onScroll={onStageScroll}>
            {mode === 'continuous' ? (
              <div className="pdf-continuous">
                {sizes.map((_, i) =>
                  renderPageShell(i + 1, Math.abs(i + 1 - page) <= 2, (el) => {
                    contRefs.current[i] = el
                  }),
                )}
              </div>
            ) : (
              <div
                className={`pdf-track ${sliding ? 'sliding' : ''}`}
                style={{
                  width: trackWidth || undefined,
                  transform: `translateX(-${viewIndex * viewWidth}px)`,
                }}
              >
                {views.map((view, vi) => (
                  <div className="pdf-view" key={view.pages.join('-')} style={{ width: viewWidth || undefined }}>
                    {view.pages.map((pageNumber) =>
                      renderPageShell(pageNumber, Math.abs(vi - viewIndex) <= 1),
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            className="pdf-nav left"
            onClick={() => stepView(-1)}
            aria-label="上一页"
            disabled={mode === 'continuous' ? page <= 1 : viewIndex <= 0}
          >
            <Icon name="chevron-left" size={24} />
          </button>
          <button
            className="pdf-nav right"
            onClick={() => stepView(1)}
            aria-label="下一页"
            disabled={mode === 'continuous' ? page >= numPages : viewIndex >= views.length - 1}
          >
            <Icon name="chevron-right" size={24} />
          </button>

          <div className="pdf-progress">
            <span style={{ width: `${numPages ? Math.max(0.5, (page / numPages) * 100) : 0}%` }} />
          </div>
          <div className="pdf-status">
            <span>{meta.fileName}</span>
            <span>
              第 {pageCountLabel} / {numPages || '—'} 页 · {pct(numPages ? page / numPages : 0)}
            </span>
          </div>

          {loading && (
            <div className="loading">
              <span className="spinner" />
              <p>{loading}</p>
            </div>
          )}

          {panel === 'outline' && (
            <aside className="panel right pdf-panel" onClick={(e) => e.stopPropagation()}>
              <div className="panel-head">
                <h2>目录与书签</h2>
                <button className="icon-btn" onClick={() => setPanel(null)} aria-label="关闭目录">
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="tabs">
                <button className={outlineTab === 'toc' ? 'on' : ''} onClick={() => setOutlineTab('toc')}>
                  目录 <span>{outline.length}</span>
                </button>
                <button className={outlineTab === 'marks' ? 'on' : ''} onClick={() => setOutlineTab('marks')}>
                  书签 <span>{bookmarks.length}</span>
                </button>
              </div>
              <div className="panel-body">
                {outlineTab === 'toc' ? (
                  outline.length ? (
                    <ul className="toc-list">
                      {outline.map((item, i) => (
                        <li key={`${item.page}-${i}`} style={{ paddingLeft: 10 + item.depth * 14 }}>
                          <button
                            className={item.page === page ? 'active' : ''}
                            onClick={() => {
                              setPanel(null)
                              goToPage(item.page)
                            }}
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="panel-empty">这个 PDF 没有内嵌目录。</p>
                  )
                ) : bookmarks.length ? (
                  <ul className="note-list">
                    {bookmarks.map((b) => (
                      <li key={b.id}>
                        <button
                          className="note-main"
                          onClick={() => {
                            setPanel(null)
                            goToPage(b.page)
                          }}
                        >
                          <span className="note-title">
                            <Icon name="bookmark" size={14} filled /> {b.label}
                          </span>
                          <span className="note-sub">
                            第 {b.page} 页 · {relTime(b.createdAt)}
                          </span>
                        </button>
                        <button
                          className="icon-btn tiny note-del"
                          onClick={() => removeBookmark(b.id)}
                          aria-label="删除书签"
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="panel-empty">还没有书签。阅读时点顶部的书签按钮，或按 B 键标记当前页。</p>
                )}
              </div>
            </aside>
          )}

          {panel === 'search' && (
            <aside className="panel right pdf-panel" onClick={(e) => e.stopPropagation()}>
              <div className="panel-head">
                <h2>全文搜索</h2>
                <button className="icon-btn" onClick={() => { cancelSearch(); setPanel(null) }} aria-label="关闭搜索">
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="search-input">
                <Icon name="search" size={17} />
                <input
                  autoFocus
                  value={searchInput}
                  placeholder="输入关键词，搜索整份 PDF"
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void runSearch(searchInput)
                  }}
                />
                {searchInput && (
                  <button className="icon-btn tiny" onClick={() => setSearchInput('')} aria-label="清空">
                    <Icon name="close" size={14} />
                  </button>
                )}
              </div>
              <div className="search-status">
                {searching ? (
                  <>
                    <span className="spinner small" />
                    正在检索 {searchProgress}%
                  </>
                ) : searchQuery && !searchHits.length ? (
                  <span>没有找到「{searchQuery}」</span>
                ) : searchHits.length ? (
                  <span>{searchHits.length} 页命中</span>
                ) : (
                  <span className="muted">搜索范围：PDF 文字层</span>
                )}
              </div>
              <div className="panel-body">
                <ul className="search-results">
                  {searchHits.map((hit) => (
                    <li key={hit.page}>
                      <button onClick={() => jumpToHit(hit)}>
                        <span className="result-chapter">
                          第 {hit.page} 页 · {hit.count} 处
                        </span>
                        <span className="result-excerpt">{hit.snippet}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          )}

          {panel === 'notes' && (
            <NotesPanel
              className="pdf-panel"
              items={noteItems}
              colors={HIGHLIGHT_COLORS}
              editingId={editingNoteId}
              initialTab={highlights.some((highlight) => highlight.note?.trim()) ? 'notes' : 'highlights'}
              emptyHint="选中 PDF 文字后，点击颜色即可高亮；高亮末尾的笔记图标可以写下自己的理解与感悟。"
              onJump={(id) => {
                const highlight = highlights.find((item) => item.id === id)
                if (!highlight) return
                setPanel(null)
                goToPage(highlight.page)
              }}
              onEdit={setEditingNoteId}
              onSave={saveHighlightNote}
              onDelete={removeHighlight}
              onClose={() => {
                setPanel(null)
                setEditingNoteId(null)
              }}
            />
          )}

          {selection && (
            <SelectionToolbar
              selection={{
                x: selection.clientRect.x,
                y: selection.clientRect.y,
                width: selection.clientRect.width,
                height: selection.clientRect.height,
                text: selection.text,
              }}
              colors={HIGHLIGHT_COLORS}
              onHighlight={addHighlight}
              onCopy={copySelection}
              onDismiss={() => setSelection(null)}
            />
          )}

          {inkActive && (
            <InkToolbar
              tool={inkTool}
              color={inkColor}
              width={inkWidth}
              count={inkCount}
              onTool={setInkTool}
              onColor={setInkColor}
              onWidth={setInkWidth}
              onUndo={() => commitInk(page, (ink[page] ?? []).slice(0, -1))}
              onClear={() => {
                commitInk(page, [])
                setToast('已清除本页墨迹')
              }}
              onDone={() => setInkActive(false)}
            />
          )}

          {ttsActive && (
            <ReadAloudBar
              paused={ttsPaused}
              rate={ttsRate}
              voiceURI={ttsVoice}
              voices={ttsVoices}
              currentText={ttsText}
              onPause={pauseTts}
              onResume={resumeTts}
              onStop={stopTts}
              onRate={changeTtsRate}
              onVoice={changeTtsVoice}
            />
          )}

          {toast && <div className="toast">{toast}</div>}
        </>
      )}
    </div>
  )
}
