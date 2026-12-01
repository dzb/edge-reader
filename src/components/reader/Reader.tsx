import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import ePub from 'epubjs'
import type {
  BookMeta,
  Bookmark,
  BookState,
  Highlight,
  InkStroke,
  LocatedChapter,
  ReaderSettings,
  TocEntry,
} from '../../types'
import { EMPTY_BOOK_STATE, DEFAULT_SETTINGS } from '../../types'
import { getBookFile, getBookState, saveBookState } from '../../lib/db'
import { MEASURES, PALETTES, installContentStyles, paletteVars } from '../../lib/theme'
import { clamp, normalizeHref, pct, uid } from '../../lib/util'

function cleanLabel(text: string): string {
  return text.replace(/[\s\u00a0\u3000]+/g, ' ').trim()
}
import { useReadAloud } from '../../lib/useReadAloud'
import { Icon } from '../Icon'
import TocPanel from './TocPanel'
import SearchPanel, { type SearchHit } from './SearchPanel'
import SettingsPanel from './SettingsPanel'
import NotesPanel from './NotesPanel'
import InkLayer from './InkLayer'
import InkToolbar, { type InkTool } from './InkToolbar'
import ReadAloudBar from './ReadAloudBar'
import SelectionToolbar from './SelectionToolbar'

type PanelKind = 'toc' | 'settings' | 'search' | 'notes' | null

interface SelectionInfo {
  cfi: string
  text: string
  x: number
  y: number
  width: number
  height: number
}

interface Props {
  meta: BookMeta
  onBack: () => void
  onMetaChange: (patch: Partial<BookMeta>) => void
}

const HIGHLIGHT_COLORS = ['#f6c344', '#8fd694', '#8ec5ff', '#ff9db1']

function baseName(href: string): string {
  const clean = normalizeHref(href).replace(/^\.\//, '')
  const parts = clean.split('/')
  return decodeURIComponent(parts[parts.length - 1] || clean).toLowerCase()
}

function flattenToc(items: any[], depth = 0, out: TocEntry[] = []): TocEntry[] {
  for (const item of items || []) {
    if (!item) continue
    out.push({
      id: String(item.id ?? item.href ?? out.length),
      href: String(item.href ?? ''),
      label: cleanLabel(String(item.label ?? '')) || '未命名章节',
      depth,
    })
    if (item.subitems?.length) flattenToc(item.subitems, depth + 1, out)
  }
  return out
}

export default function Reader({ meta, onBack, onMetaChange }: Props) {
  const viewerRef = useRef<HTMLDivElement>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const viewerWrapRef = useRef<HTMLDivElement>(null)
  const preloadTimer = useRef<number | undefined>(undefined)
  const bookRef = useRef<any>(null)
  const renditionRef = useRef<any>(null)
  const bootedRef = useRef(false)
  const chapterMapRef = useRef<Map<string, string>>(new Map())
  const locRef = useRef<LocatedChapter>({
    chapter: '',
    page: 1,
    total: 1,
    percent: 0,
    href: '',
    atStart: true,
    atEnd: false,
  })
  const settingsRef = useRef<ReaderSettings>(DEFAULT_SETTINGS)
  const panelRef = useRef<PanelKind>(null)
  const inkActiveRef = useRef(false)
  const selectionRef = useRef<SelectionInfo | null>(null)
  const preloadedRef = useRef<Set<string>>(new Set())
  const idleTimer = useRef<number | undefined>(undefined)
  const metaChangeRef = useRef(onMetaChange)
  metaChangeRef.current = onMetaChange

  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_SETTINGS)
  settingsRef.current = settings
  const [booted, setBooted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loc, setLoc] = useState<LocatedChapter>(locRef.current)
  const [toc, setToc] = useState<TocEntry[]>([])
  const [panel, setPanel] = useState<PanelKind>(null)
  panelRef.current = panel
  const [chrome, setChrome] = useState(true)
  const [inkActive, setInkActive] = useState(false)
  inkActiveRef.current = inkActive
  const [inkTool, setInkTool] = useState<InkTool>('pen')
  const [inkColor, setInkColor] = useState('#1b1b1b')
  const [inkWidth, setInkWidth] = useState(2.2)
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [ink, setInk] = useState<Record<string, InkStroke[]>>({})
  const [selection, setSelection] = useState<SelectionInfo | null>(null)
  selectionRef.current = selection
  const [isSpread, setIsSpread] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchProgress, setSearchProgress] = useState({ done: 0, total: 0 })
  const searchToken = useRef(0)

  const palette = PALETTES[settings.theme]
  const turnRef = useRef<((dir: 1 | -1) => Promise<boolean>) | null>(null)
  const getRendition = useCallback(() => renditionRef.current, [])

  const tts = useReadAloud(
    getRendition,
    useCallback(async () => {
      const fn = turnRef.current
      if (fn) return fn(1)
      try {
        return !!(await renditionRef.current?.next())
      } catch {
        return false
      }
    }, []),
  )
  const ttsRef = useRef(tts)
  ttsRef.current = tts

  const persist = useMemo(
    () =>
      (() => {
        let timer: number | undefined
        return (state: BookState) => {
          window.clearTimeout(timer)
          timer = window.setTimeout(() => {
            saveBookState(meta.id, state).catch(() => {})
          }, 400)
        }
      })(),
    [meta.id],
  )

  // Keep the delegated state in sync with the latest reader state.
  useEffect(() => {
    const state: BookState = {
      location: loc.cfi,
      progress: loc.percent,
      bookmarks,
      highlights,
      ink,
      settings,
    }
    persist(state)
    if (loc.cfi && loc.cfi !== meta.location) {
      metaChangeRef.current({ location: loc.cfi, progress: loc.percent })
    }
  }, [loc.cfi, loc.percent, bookmarks, highlights, ink, settings, persist, meta.location])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  // ---------------------------------------------------------------- boot ----
  useEffect(() => {
    let disposed = false
    const viewer = viewerRef.current
    if (!viewer) return

    ;(async () => {
      try {
        const file = await getBookFile(meta.id)
        if (!file) throw new Error('没有找到这本书的文件，请重新导入。')
        const st = (await getBookState(meta.id)) ?? EMPTY_BOOK_STATE
        if (disposed) return
        const s: ReaderSettings = { ...DEFAULT_SETTINGS, ...(st.settings ?? {}) }
        setSettings(s)
        settingsRef.current = s
        setBookmarks(st.bookmarks ?? [])
        setHighlights(st.highlights ?? [])
        setInk(st.ink ?? {})

        const book: any = ePub(file)
        bookRef.current = book
        await book.ready
        if (disposed) return

        try {
          const nav = await book.loaded.navigation
          const flat = flattenToc(nav?.toc ?? [])
          chapterMapRef.current = new Map(flat.map((t) => [baseName(t.href), t.label]))
          setToc(flat)
        } catch {
          /* books without a nav document */
        }

        const rendition: any = book.renderTo(viewer, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: s.spread === 'single' ? 'none' : 'auto',
          minSpreadWidth: 820,
          gap: 96,
          allowScriptedContent: false,
        })
        renditionRef.current = rendition

        const applyStyles = () => {
          const current = settingsRef.current
          try {
            rendition.getContents().forEach((c: any) => installContentStyles(c, current, PALETTES[current.theme]))
          } catch {
            /* ignore */
          }
        }

        rendition.hooks.content.register((contents: any) => {
          installContentStyles(contents, settingsRef.current, PALETTES[settingsRef.current.theme])
        })

        const handleRelocated = (location: any) => {
          const start = location?.start
          if (!start) return
          const href = start.href ?? ''
          const chapter = chapterMapRef.current.get(baseName(href)) || ''
          // epub.js reports 0% until its locations index is generated, and its
          // CFI percentages can round down to 0 inside a chapter. Compute a
          // spine-based estimate and prefer the real percentage when it is useful.
          const locationsReady = (bookRef.current?.locations?.length?.() ?? 0) > 0
          const spine = bookRef.current?.spine
          const spineTotal = spine?.length || 1
          let index = start.index
          if (typeof index !== 'number' || index < 0) {
            try {
              index = spine?.get(href)?.index ?? 0
            } catch {
              index = 0
            }
          }
          const within = (start.displayed?.page ?? 1) / Math.max(1, start.displayed?.total ?? 1)
          let percent = clamp((index + within) / spineTotal, 0, 1)
          if (locationsReady && typeof start.percentage === 'number' && start.percentage > 0) {
            percent = start.percentage
          }
          const next: LocatedChapter = {
            chapter,
            href,
            page: start.displayed?.page ?? 1,
            total: start.displayed?.total ?? 1,
            percent: clamp(percent, 0, 1),
            cfi: start.cfi,
            atStart: !!location.atStart,
            atEnd: !!location.atEnd,
          }
          locRef.current = next
          setLoc(next)
          setSelection(null)
          setIsSpread(rendition?.manager?.layout?.divisor === 2)
          ttsRef.current.handleRelocated()
          window.clearTimeout(preloadTimer.current)
          preloadTimer.current = window.setTimeout(() => preloadRef.current(), 260)
        }

        const handleSelected = (cfiRange: string, contents: any) => {
          const sel = contents?.window?.getSelection?.()
          const text = sel?.toString?.().trim?.() ?? ''
          if (!text) return
          const range = sel.getRangeAt(0)
          const rect = range.getBoundingClientRect()
          const frame = contents.document?.defaultView?.frameElement as HTMLElement | null
          const frameRect = frame?.getBoundingClientRect()
          const viewerRect = viewerRef.current?.getBoundingClientRect()
          if (!frameRect || !viewerRect) return
          setSelection({
            cfi: cfiRange,
            text,
            x: frameRect.left - viewerRect.left + rect.left,
            y: frameRect.top - viewerRect.top + rect.top,
            width: rect.width,
            height: rect.height,
          })
        }

        rendition.on('relocated', handleRelocated)
        rendition.on('selected', handleSelected)
        rendition.on('rendered', () => {
          applyStyles()
        })

        await rendition.display(st.location || undefined)
        if (disposed) return

        // Re-apply stored highlights once the first page is on screen.
        for (const h of st.highlights ?? []) {
          try {
            rendition.annotations.highlight(h.cfi, {}, undefined, 'er-hl', {
              fill: h.color,
              'fill-opacity': '0.42',
              'mix-blend-mode': 'multiply',
            })
          } catch {
            /* ignore broken cfi */
          }
        }

        bootedRef.current = true
        setBooted(true)
        setIsSpread(rendition?.manager?.layout?.divisor === 2)

        window.setTimeout(() => {
          if (disposed) return
          try {
            book.locations.generate(1200).then(() => {
              if (disposed) return
              const current = locRef.current
              if (!current.cfi) return
              const percent = book.locations.percentageFromCfi(current.cfi)
              if (typeof percent === 'number' && Number.isFinite(percent)) {
                const next = { ...current, percent: clamp(percent, 0, 1) }
                locRef.current = next
                setLoc(next)
              }
            })
          } catch {
            /* ignore */
          }
        }, 700)
      } catch (e: any) {
        console.error(e)
        if (!disposed) setError(e?.message || '无法打开这本书。')
      }
    })()

    return () => {
      disposed = true
      try {
        bookRef.current?.destroy()
      } catch {
        /* ignore */
      }
      bookRef.current = null
      renditionRef.current = null
    }
  }, [meta.id])

  // --------------------------------------------------------- repagination ---
  const applyContentStyles = useCallback(() => {
    const rendition = renditionRef.current
    if (!rendition) return
    try {
      rendition
        .getContents()
        .forEach((c: any) => installContentStyles(c, settingsRef.current, PALETTES[settingsRef.current.theme]))
    } catch {
      /* ignore */
    }
  }, [])

  const repaginate = useCallback(() => {
    const rendition = renditionRef.current
    if (!rendition || !bootedRef.current) return
    const cfi = locRef.current.cfi
    try {
      rendition.manager.resize()
      if (cfi) rendition.display(cfi)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (!bootedRef.current) return
    const rendition = renditionRef.current
    if (!rendition) return
    try {
      rendition.spread(settings.spread === 'single' ? 'none' : 'auto')
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(repaginate, 90)
    return () => window.clearTimeout(t)
  }, [settings.fontSize, settings.lineHeight, settings.font, settings.measure, settings.spread, repaginate])

  useEffect(() => {
    applyContentStyles()
  }, [settings.theme, settings.fontSize, settings.lineHeight, settings.font, settings.justify, settings.indent, applyContentStyles])

  /** Warm the neighbours so a turn spends its time on layout, not unzipping. */
  const preloadNeighbours = useCallback(() => {
    const book = bookRef.current
    const spine = book?.spine
    if (!spine) return
    let index = -1
    try {
      index = spine.get(locRef.current.href)?.index ?? -1
    } catch {
      index = -1
    }
    if (index < 0) return
    for (const offset of [1, -1]) {
      const item = spine.get(index + offset)
      if (!item?.href || preloadedRef.current.has(item.href)) continue
      preloadedRef.current.add(item.href)
      try {
        item.load(book.load.bind(book)).catch(() => {})
      } catch {
        /* ignore */
      }
    }
  }, [])
  const preloadRef = useRef(preloadNeighbours)
  preloadRef.current = preloadNeighbours

  // ------------------------------------------------------------- paging ----
  interface TurnJob {
    dir: 1 | -1
    rapid: boolean
    resolve: (ok: boolean) => void
  }
  const turnQueue = useRef<TurnJob[]>([])
  const draining = useRef(false)

  const doTurn = useCallback(async (dir: 1 | -1, rapid: boolean): Promise<boolean> => {
    const rendition = renditionRef.current
    if (!rendition) return false
    if (dir > 0 && locRef.current.atEnd) return false
    if (dir < 0 && locRef.current.atStart) return false

    try {
      if (dir > 0) await rendition.next()
      else await rendition.prev()
    } catch {
      /* epub.js throws while a book is being torn down */
    }

    const wrap = paperRef.current
    if (wrap) {
      // Held-key paging swaps instantly; a single tap gets the sheet motion.
      wrap.classList.remove('turn-next', 'turn-prev')
      if (!rapid) {
        void wrap.offsetWidth
        wrap.classList.add(dir > 0 ? 'turn-next' : 'turn-prev')
        const done = () => wrap.classList.remove('turn-next', 'turn-prev')
        wrap.addEventListener('animationend', done, { once: true })
        window.setTimeout(done, 420)
      }
    }
    return true
  }, [])

  const drainTurns = useCallback(async () => {
    if (draining.current) return
    draining.current = true
    try {
      while (turnQueue.current.length) {
        const job = turnQueue.current.shift()!
        let ok = false
        try {
          ok = await doTurn(job.dir, job.rapid)
        } catch {
          ok = false
        }
        job.resolve(ok)
      }
    } finally {
      draining.current = false
    }
  }, [doTurn])

  const turn = useCallback(
    (dir: 1 | -1): Promise<boolean> => {
      if (!renditionRef.current) return Promise.resolve(false)
      if (dir > 0 && locRef.current.atEnd) return Promise.resolve(false)
      if (dir < 0 && locRef.current.atStart) return Promise.resolve(false)
      return new Promise<boolean>((resolve) => {
        turnQueue.current.push({ dir, rapid: turnQueue.current.length > 0 || draining.current, resolve })
        void drainTurns()
      })
    },
    [drainTurns],
  )
  turnRef.current = turn

  // --------------------------------------------------------------- chrome ---
  useEffect(() => {
    const wake = () => {
      setChrome(true)
      window.clearTimeout(idleTimer.current)
      idleTimer.current = window.setTimeout(() => {
        if (!panelRef.current && !inkActiveRef.current && !selectionRef.current) setChrome(false)
      }, 3200)
    }
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    window.addEventListener('keydown', wake)
    window.addEventListener('wheel', wake, { passive: true })
    wake()
    return () => {
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
      window.removeEventListener('wheel', wake)
      window.clearTimeout(idleTimer.current)
    }
  }, [])

  useEffect(() => {
    if (panel || inkActive || selection) setChrome(true)
  }, [panel, inkActive, selection])

  // ------------------------------------------------------------ shortcuts ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const key = e.key
      if (key === 'ArrowRight' || key === 'PageDown' || (key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        void turn(1)
      } else if (key === 'ArrowLeft' || key === 'PageUp' || (key === ' ' && e.shiftKey)) {
        e.preventDefault()
        void turn(-1)
      } else if (key === 'Escape') {
        if (panel) setPanel(null)
        else if (inkActive) setInkActive(false)
        else if (selection) setSelection(null)
      } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'f') {
        e.preventDefault()
        setPanel('search')
      } else if (key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) {
        void toggleFullscreen()
      } else if (key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) {
        toggleBookmark()
      } else if (key.toLowerCase() === 't') {
        setPanel((p) => (p === 'toc' ? null : 'toc'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, inkActive, selection, turn, loc.cfi])

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------- actions ---
  const bookmarked = useMemo(() => bookmarks.some((b) => b.cfi === loc.cfi), [bookmarks, loc.cfi])

  function toggleBookmark() {
    if (!loc.cfi) return
    if (bookmarked) {
      setBookmarks((prev) => prev.filter((b) => b.cfi !== loc.cfi))
      setToast('已移除书签')
    } else {
      const bookmark: Bookmark = {
        id: uid(),
        cfi: loc.cfi,
        label: `${loc.chapter || '当前位置'} · 第 ${loc.page}/${loc.total} 页`,
        chapter: loc.chapter,
        percent: loc.percent,
        createdAt: Date.now(),
      }
      setBookmarks((prev) => [bookmark, ...prev])
      setToast('已添加书签')
    }
  }

  function jumpTo(target?: string | null) {
    const rendition = renditionRef.current
    if (!rendition || !target) return
    setPanel(null)
    setSelection(null)
    rendition.display(target).catch(() => setToast('无法跳转到该位置'))
  }

  function handleBack() {
    ttsRef.current.stop()
    onBack()
  }

  function addHighlight(color: string) {
    const rendition = renditionRef.current
    if (!rendition || !selection) return
    const highlight: Highlight = {
      id: uid(),
      cfi: selection.cfi,
      text: selection.text.slice(0, 500),
      color,
      createdAt: Date.now(),
    }
    try {
      rendition.annotations.highlight(highlight.cfi, {}, undefined, 'er-hl', {
        fill: highlight.color,
        'fill-opacity': '0.42',
        'mix-blend-mode': 'multiply',
      })
    } catch {
      /* ignore */
    }
    setHighlights((prev) => [highlight, ...prev])
    setSelection(null)
    window.getSelection()?.removeAllRanges()
    setToast('已高亮所选文字')
  }

  function removeHighlight(id: string) {
    const rendition = renditionRef.current
    const target = highlights.find((h) => h.id === id)
    if (!rendition || !target) return
    try {
      rendition.annotations.remove(target.cfi, 'highlight')
    } catch {
      /* ignore */
    }
    setHighlights((prev) => prev.filter((h) => h.id !== id))
  }

  function removeBookmark(id: string) {
    setBookmarks((prev) => prev.filter((b) => b.id !== id))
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

  // --------------------------------------------------------------- search ---
  async function runSearch(query: string) {
    const book = bookRef.current
    const q = query.trim()
    if (!book || !q) {
      setResults([])
      return
    }
    const token = ++searchToken.current
    const items = book.spine?.spineItems ?? []
    setSearching(true)
    setSearchProgress({ done: 0, total: items.length })
    const found: SearchHit[] = []
    for (let i = 0; i < items.length; i++) {
      if (token !== searchToken.current) return
      const item = items[i]
      try {
        await item.load(book.load.bind(book))
        const matches: { cfi: string; excerpt: string }[] = item.find(q) || []
        const chapter = chapterMapRef.current.get(baseName(item.href)) || `第 ${i + 1} 节`
        for (const m of matches) {
          found.push({ cfi: m.cfi, excerpt: m.excerpt, chapter })
          if (found.length >= 300) break
        }
        item.unload()
      } catch {
        /* skip broken section */
      }
      setSearchProgress({ done: i + 1, total: items.length })
      if (found.length >= 300) break
    }
    if (token !== searchToken.current) return
    setResults(found)
    setSearching(false)
  }

  // ------------------------------------------------------------ rendering ---
  const pageKey = loc.cfi ?? ''
  const pageStrokes = ink[pageKey] ?? []
  const bookWidth = settings.spread === 'single' ? Math.min(MEASURES[settings.measure], 780) : MEASURES[settings.measure]

  function commitStrokes(strokes: InkStroke[]) {
    if (!pageKey) return
    setInk((prev) => {
      const next = { ...prev }
      if (strokes.length) next[pageKey] = strokes
      else delete next[pageKey]
      return next
    })
  }

  return (
    <div className="reader" style={paletteVars(palette) as CSSProperties} data-theme={settings.theme}>
      {error ? (
        <div className="reader-error">
          <Icon name="book" size={48} />
          <h2>打不开这本书</h2>
          <p>{error}</p>
          <button className="btn primary" onClick={onBack}>
            返回书架
          </button>
        </div>
      ) : (
        <>
          <header className={`topbar ${chrome ? '' : 'away'}`}>
            <button className="icon-btn" onClick={handleBack} title="返回书架 (Esc)" aria-label="返回书架">
              <Icon name="back" />
            </button>
            <div className="doc">
              {meta.cover ? <img className="doc-cover" src={meta.cover} alt="" /> : null}
              <div className="doc-text">
                <div className="doc-title">{meta.title}</div>
                <div className="doc-chapter">{loc.chapter || '　'}</div>
              </div>
            </div>
            <div className="topbar-actions">
              <button
                className={`icon-btn ${bookmarked ? 'on' : ''}`}
                onClick={toggleBookmark}
                title="书签 (B)"
                aria-label="书签"
              >
                <Icon name="bookmark" filled={bookmarked} />
              </button>
              <button
                className={`icon-btn ${panel === 'toc' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'toc' ? null : 'toc'))}
                title="目录 (T)"
                aria-label="目录"
              >
                <Icon name="toc" />
              </button>
              <button
                className={`icon-btn ${panel === 'notes' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'notes' ? null : 'notes'))}
                title="书签与高亮"
                aria-label="书签与高亮"
              >
                <Icon name="note" />
              </button>
              <button
                className={`icon-btn ${panel === 'search' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'search' ? null : 'search'))}
                title="搜索 (Ctrl+F)"
                aria-label="搜索"
              >
                <Icon name="search" />
              </button>
              <button
                className={`icon-btn ${tts.active ? 'on' : ''}`}
                onClick={() => (tts.active ? tts.stop() : tts.start())}
                title="朗读"
                aria-label="朗读"
              >
                <Icon name="read" />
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
                className={`icon-btn ${panel === 'settings' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'settings' ? null : 'settings'))}
                title="阅读设置"
                aria-label="阅读设置"
              >
                <Icon name="type" />
              </button>
              <button className="icon-btn" onClick={toggleFullscreen} title="全屏 (F)" aria-label="全屏">
                <Icon name="fullscreen" />
              </button>
            </div>
          </header>

          <div className="stage">
            <div className="book-shell">
              <div className={`book ${isSpread ? 'spread' : ''} ${inkActive ? 'inking' : ''}`} ref={paperRef} style={{ maxWidth: bookWidth }}>
                {isSpread ? (
                  <>
                    <div className="page-sheet left" aria-hidden="true" />
                    <div className="page-sheet right" aria-hidden="true" />
                  </>
                ) : (
                  <div className="page-sheet single" aria-hidden="true" />
                )}
                <button className="page-hit left" onClick={() => void turn(-1)} aria-label="上一页" tabIndex={-1} />
                <button className="page-hit right" onClick={() => void turn(1)} aria-label="下一页" tabIndex={-1} />
                <div className="viewer-wrap" ref={viewerWrapRef}>
                  <div className={`viewer ${isSpread ? 'is-spread' : ''}`} ref={viewerRef} />
                  <InkLayer
                    active={inkActive}
                    strokes={pageStrokes}
                    tool={inkTool}
                    color={inkColor}
                    width={inkWidth}
                    onCommit={commitStrokes}
                  />
                  {selection && (
                    <SelectionToolbar
                      selection={selection}
                      onHighlight={addHighlight}
                      onCopy={copySelection}
                      onDismiss={() => setSelection(null)}
                      colors={HIGHLIGHT_COLORS}
                    />
                  )}
                </div>
              </div>

              <button className="nav-arrow left" onClick={() => void turn(-1)} aria-label="上一页" tabIndex={-1}>
                <Icon name="chevron-left" size={26} />
              </button>
              <button className="nav-arrow right" onClick={() => void turn(1)} aria-label="下一页" tabIndex={-1}>
                <Icon name="chevron-right" size={26} />
              </button>

              <div className="book-foot">
                <span className="foot-chapter">{loc.chapter}</span>
                <span className="foot-pages">
                  {loc.total > 1 ? `第 ${loc.page} / ${loc.total} 页` : '第 1 页'}
                  <i>·</i>
                  {pct(loc.percent)}
                </span>
              </div>
            </div>
          </div>

          <div className={`bottombar ${chrome ? '' : 'away'}`}>
            <div className="progress-track">
              <span style={{ width: `${Math.max(0.4, loc.percent * 100)}%` }} />
            </div>
          </div>

          {!booted && !error && (
            <div className="loading">
              <span className="spinner" />
              <p>正在展开书卷…</p>
            </div>
          )}

          {panel === 'toc' && (
            <TocPanel
              toc={toc}
              currentHref={loc.href}
              percent={loc.percent}
              onJump={(href) => jumpTo(href)}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'settings' && (
            <SettingsPanel
              settings={settings}
              onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'search' && (
            <SearchPanel
              query={searchQuery}
              onQuery={(q) => {
                setSearchQuery(q)
                void runSearch(q)
              }}
              results={results}
              searching={searching}
              progress={searchProgress}
              onJump={(hit) => jumpTo(hit.cfi)}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'notes' && (
            <NotesPanel
              bookmarks={bookmarks}
              highlights={highlights}
              onJump={(cfi) => jumpTo(cfi)}
              onDeleteBookmark={removeBookmark}
              onDeleteHighlight={removeHighlight}
              onClose={() => setPanel(null)}
            />
          )}

          {inkActive && (
            <InkToolbar
              tool={inkTool}
              color={inkColor}
              width={inkWidth}
              onTool={setInkTool}
              onColor={setInkColor}
              onWidth={setInkWidth}
              onUndo={() => commitStrokes(pageStrokes.slice(0, -1))}
              onClear={() => {
                commitStrokes([])
                setToast('已清除本页墨迹')
              }}
              onDone={() => setInkActive(false)}
              count={pageStrokes.length}
            />
          )}

          {tts.active && (
            <ReadAloudBar
              paused={tts.paused}
              rate={tts.rate}
              voiceURI={tts.voiceURI}
              voices={tts.voices}
              currentText={tts.currentText}
              onPause={tts.pause}
              onResume={tts.resume}
              onStop={tts.stop}
              onRate={tts.setRate}
              onVoice={tts.setVoice}
            />
          )}

          {toast && <div className="toast">{toast}</div>}
        </>
      )}
    </div>
  )
}
