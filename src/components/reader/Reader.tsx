import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import ePub, { EpubCFI } from 'epubjs'
import type {
  BookMeta,
  Bookmark,
  BookState,
  GlobalSettings,
  Highlight,
  InkStroke,
  LocatedChapter,
  ReaderSettings,
  TocEntry,
} from '../../types'
import { EMPTY_BOOK_STATE, DEFAULT_SETTINGS, DEFAULT_GLOBAL_SETTINGS } from '../../types'
import { getBookFile, getBookState, loadGlobalSettings, saveBookState, saveGlobalSettings } from '../../lib/db'
import { MEASURES, PALETTES, FONT_STACKS, installContentStyles, paletteVars } from '../../lib/theme'
import { clamp, debounce, normalizeHref, pct, relTime, uid } from '../../lib/util'
import { HIGHLIGHT_COLORS, PEN_COLORS, modernizeHighlightColor } from '../../lib/colors'
import { shortcutLabel } from '../../lib/platform'
import { toggleFullscreen as toggleNativeFullscreen } from '../../lib/fullscreen'
import { animatePageScroll, fadePageContent, prefersReducedMotion } from '../../lib/pageTransition'

const EMPTY_STROKES: InkStroke[] = []

/** Persisted settings can come from older versions or a damaged record. */
function normalizeSettings(raw: Partial<ReaderSettings> | undefined): ReaderSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(raw ?? {}) }
  return {
    ...merged,
    theme: merged.theme in PALETTES ? merged.theme : DEFAULT_SETTINGS.theme,
    measure: merged.measure in MEASURES ? merged.measure : DEFAULT_SETTINGS.measure,
    font: merged.font in FONT_STACKS ? merged.font : DEFAULT_SETTINGS.font,
    fontSource:
      merged.fontSource === 'publisher' || merged.fontSource === 'reader'
        ? merged.fontSource
        : 'publisher-font',
    spread: merged.spread === 'single' ? 'single' : 'auto',
    fontSize: clamp(Number(merged.fontSize) || DEFAULT_SETTINGS.fontSize, 12, 34),
    lineHeight: clamp(Number(merged.lineHeight) || DEFAULT_SETTINGS.lineHeight, 1.2, 2.6),
    indent: !!merged.indent,
    justify: !!merged.justify,
  }
}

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

/** Below this live text-viewport width, an auto spread becomes one column. */
const MIN_SPREAD_WIDTH = 820

type PanelKind = 'toc' | 'settings' | 'search' | 'notes' | null

interface SelectionInfo {
  cfi: string
  text: string
  x: number
  y: number
  width: number
  height: number
}

interface ReaderNotePin {
  id: string
  x: number
  y: number
  hasNote: boolean
  doc: Document
  /** Rect coordinates in the chapter iframe viewport, for hover hit-testing. */
  rects: { left: number; top: number; right: number; bottom: number }[]
}

interface Props {
  meta: BookMeta
  onBack: () => void
  onMetaChange: (patch: Partial<BookMeta>) => void
}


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


function decodePath(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function normalizePath(value: string): string {
  const parts = value.replace(/\\/g, '/').split('/')
  const out: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

/**
 * TOC hrefs are relative to the navigation document, which is not always next
 * to the OPF. Resolve them to a spine href so `rendition.display` can find it.
 */
function resolveTocHref(book: any, href: string): string {
  if (!href) return href
  const [rawPath, hash] = href.split('#')
  const decoded = decodePath(rawPath)
  const path = book?.path
  const packaging = book?.packaging
  if (!path || typeof path.resolve !== 'function' || !packaging) return href
  const opfPath: string = path.path || ''
  const opfDir = opfPath.slice(0, opfPath.lastIndexOf('/') + 1)
  let navDir = opfDir
  try {
    const navPath = packaging.navPath || packaging.ncxPath
    if (navPath) {
      const navAbsolute = String(path.resolve(navPath))
      navDir = navAbsolute.slice(0, navAbsolute.lastIndexOf('/') + 1)
    }
  } catch {
    navDir = opfDir
  }
  const candidates = new Set<string>([
    normalizePath(navDir + decoded),
    normalizePath(opfDir + decoded),
    normalizePath(decoded),
  ])
  const items: any[] = book?.spine?.spineItems ?? []
  for (const item of items) {
    if (!item?.href) continue
    let absolute = ''
    try {
      absolute = normalizePath(String(path.resolve(item.href)))
    } catch {
      continue
    }
    if (candidates.has(absolute)) return hash ? `${item.href}#${hash}` : item.href
  }
  const base = decoded.split('/').pop() ?? ''
  const matches = items.filter((item) => (item.href || '').split('/').pop() === base)
  if (matches.length === 1) return hash ? `${matches[0].href}#${hash}` : matches[0].href
  return href
}

export default function Reader({ meta, onBack, onMetaChange }: Props) {
  const viewerRef = useRef<HTMLDivElement>(null)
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
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS)
  const [settingsOverride, setSettingsOverride] = useState<Partial<ReaderSettings> | null>(null)
  const [settingsScope, setSettingsScope] = useState<'global' | 'book'>('global')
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
  const [inkColor, setInkColor] = useState(PEN_COLORS[0])
  const [inkWidth, setInkWidth] = useState(2.2)
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const bookmarksRef = useRef(bookmarks)
  bookmarksRef.current = bookmarks
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const highlightsRef = useRef<Highlight[]>(highlights)
  highlightsRef.current = highlights
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [notePins, setNotePins] = useState<ReaderNotePin[]>([])
  const notePinsRef = useRef<ReaderNotePin[]>([])
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null)
  const hoveredNoteIdRef = useRef<string | null>(null)
  const noteHoverTimer = useRef<number | undefined>(undefined)
  const notePinRaf = useRef(0)
  const syncNotePinsRef = useRef<() => void>(() => {})
  const scheduleNotePinsRef = useRef<() => void>(() => {})
  const [ink, setInk] = useState<Record<string, InkStroke[]>>({})
  const inkRef = useRef(ink)
  inkRef.current = ink
  const [inkProjection, setInkProjection] = useState<Record<string, { x: number; y: number; w: number; h: number }>>({})
  const [selection, setSelection] = useState<SelectionInfo | null>(null)
  selectionRef.current = selection
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth)
  const [toast, setToast] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchProgress, setSearchProgress] = useState({ done: 0, total: 0 })
  const searchToken = useRef(0)
  const searchTimer = useRef<number | undefined>(undefined)

  const palette = PALETTES[settings.theme]
  const availableTextWidth = Math.max(1, viewportWidth - 120)
  const effectiveSingle =
    settings.spread === 'single' || (settings.spread === 'auto' && availableTextWidth < MIN_SPREAD_WIDTH)
  const turnRef = useRef<((dir: 1 | -1) => Promise<boolean>) | null>(null)
  const turnQueue = useRef<TurnJob[]>([])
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

  function setNoteHover(id: string | null) {
    if (hoveredNoteIdRef.current === id) return
    hoveredNoteIdRef.current = id
    setHoveredNoteId(id)
  }

  function cancelNoteHoverClear() {
    window.clearTimeout(noteHoverTimer.current)
  }

  function scheduleNoteHoverClear() {
    window.clearTimeout(noteHoverTimer.current)
    noteHoverTimer.current = window.setTimeout(() => setNoteHover(null), 180)
  }

  const syncNotePins = useCallback(() => {
    const rendition = renditionRef.current
    const viewer = viewerRef.current
    const wrap = viewer?.parentElement
    if (!rendition || !viewer || !wrap) {
      notePinsRef.current = []
      setNotePins([])
      return
    }
    const wrapRect = wrap.getBoundingClientRect()
    const next: ReaderNotePin[] = []
    for (const highlight of highlightsRef.current) {
      let range: Range | undefined
      try {
        range = rendition.getRange(highlight.cfi)
      } catch {
        range = undefined
      }
      if (!range) continue
      const doc = range.startContainer?.ownerDocument as Document | undefined
      const frame = doc?.defaultView?.frameElement as HTMLElement | null
      if (!doc || !frame) continue
      const frameRect = frame.getBoundingClientRect()
      const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 1 && rect.height > 1)
      if (!rects.length) continue
      const visible = rects
        .map((rect) => ({
          left: frameRect.left - wrapRect.left + rect.left,
          top: frameRect.top - wrapRect.top + rect.top,
          right: frameRect.left - wrapRect.left + rect.right,
          bottom: frameRect.top - wrapRect.top + rect.bottom,
        }))
        .filter(
          (rect) =>
            rect.right > 0 &&
            rect.left < wrapRect.width &&
            rect.bottom > 0 &&
            rect.top < wrapRect.height,
        )
      if (!visible.length) continue
      const last = visible[visible.length - 1]
      next.push({
        id: highlight.id,
        x: clamp(last.right + 7, 10, Math.max(10, wrapRect.width - 10)),
        y: clamp(last.top + (last.bottom - last.top) / 2, 10, Math.max(10, wrapRect.height - 10)),
        hasNote: !!highlight.note?.trim(),
        doc,
        rects: rects.map((rect) => ({
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
        })),
      })
    }
    notePinsRef.current = next
    setNotePins(next)
    if (hoveredNoteIdRef.current && !next.some((pin) => pin.id === hoveredNoteIdRef.current)) {
      setNoteHover(null)
    }
  }, [])

  const scheduleNotePins = useCallback(() => {
    if (notePinRaf.current) return
    notePinRaf.current = requestAnimationFrame(() => {
      notePinRaf.current = 0
      syncNotePinsRef.current()
    })
  }, [])

  syncNotePinsRef.current = syncNotePins
  scheduleNotePinsRef.current = scheduleNotePins

  useEffect(() => {
    scheduleNotePins()
  }, [highlights, loc.cfi, settings.fontSize, settings.lineHeight, settings.font, settings.measure, settings.spread, viewportWidth, scheduleNotePins])

  useEffect(() => {
    return () => {
      cancelAnimationFrame(notePinRaf.current)
      window.clearTimeout(noteHoverTimer.current)
    }
  }, [])

  useEffect(() => {
    if (panel !== 'notes') setEditingNoteId(null)
  }, [panel])

  const lastStateRef = useRef<BookState | null>(null)
  const stateLoadedRef = useRef(false)
  const persist = useMemo(
    () => debounce((state: BookState) => saveBookState(meta.id, state).catch(() => {}), 400),
    [meta.id],
  )

  // Keep the delegated state in sync with the latest reader state.
  useEffect(() => {
    // Never write before the stored state has been loaded: a failed open or a
    // quick exit would otherwise overwrite bookmarks/highlights with blanks.
    if (!stateLoadedRef.current) return
    const state: BookState = {
      location: loc.cfi,
      progress: loc.percent,
      bookmarks,
      highlights,
      ink,
      settings,
      settingsOverride: settingsScope === 'book' ? (settingsOverride ?? settings) : null,
    }
    lastStateRef.current = state
    persist(state)
    if (loc.cfi && loc.cfi !== meta.location) {
      metaChangeRef.current({ location: loc.cfi, progress: loc.percent })
    }
  }, [loc.cfi, loc.percent, bookmarks, highlights, ink, settings, settingsOverride, settingsScope, persist, meta.location])

  useEffect(() => {
    const flush = () => {
      if (stateLoadedRef.current && lastStateRef.current) persist.flush(lastStateRef.current)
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

  // ---------------------------------------------------------------- boot ----
  useEffect(() => {
    let disposed = false
    let scrollContainer: HTMLElement | undefined
    const onNoteScroll = () => scheduleNotePinsRef.current()
    const viewer = viewerRef.current
    if (!viewer) return

    ;(async () => {
      try {
        const file = await getBookFile(meta.id)
        if (!file) throw new Error('没有找到这本书的文件，请重新导入。')
        const st = (await getBookState(meta.id)) ?? EMPTY_BOOK_STATE
        if (disposed) return
        const storedGlobal = await loadGlobalSettings()
        if (disposed) return
        const globalNext: GlobalSettings = {
          version: 1,
          epub: normalizeSettings(storedGlobal?.epub),
          pdf: { ...DEFAULT_GLOBAL_SETTINGS.pdf, ...(storedGlobal?.pdf ?? {}) },
        }
        setGlobalSettings(globalNext)
        const legacy = st.settings && Object.keys(st.settings).length ? st.settings : null
        const override = st.settingsOverride !== undefined ? st.settingsOverride : legacy
        const effectiveOverride = override ?? null
        setSettingsOverride(effectiveOverride)
        setSettingsScope(effectiveOverride ? 'book' : 'global')
        const s: ReaderSettings = normalizeSettings({ ...globalNext.epub, ...(effectiveOverride ?? {}) })
        setSettings(s)
        settingsRef.current = s
        const marks = Array.isArray(st.bookmarks) ? st.bookmarks : []
        const notes = Array.isArray(st.highlights)
          ? st.highlights.map((highlight: any) => ({ ...highlight, color: modernizeHighlightColor(String(highlight.color ?? '')) }))
          : []
        const strokes = st.ink && typeof st.ink === 'object' ? st.ink : {}
        setBookmarks(marks)
        setHighlights(notes)
        setInk(strokes)
        stateLoadedRef.current = true

        const book: any = ePub(file)
        bookRef.current = book
        await book.ready
        if (disposed) return

        // Keep the iframe scriptable enough for parent-installed interaction
        // handlers (notably link clicks in WKWebView), but forbid every script
        // that may be embedded in the EPUB itself.
        try {
          const csp = '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'"/>'
          // epub.js registers its resource-substitution hook (relative paths ->
          // blob URLs) on the same serialize chain, writing the result into
          // section.output. Base the CSP injection on section.output so we
          // extend that result instead of clobbering it with the raw pre-hook
          // `output` argument, which would revert every <img>/<a> to its
          // original relative path and break all images.
          book.spine.hooks.serialize.register((output: string, section: any) => {
            const current: string = typeof section?.output === 'string' ? section.output : output
            if (/<head[^>]*>/i.test(current)) {
              section.output = current.replace(/<head([^>]*)>/i, `<head$1>${csp}`)
            } else if (/<html[^>]*>/i.test(current)) {
              section.output = current.replace(/<html([^>]*)>/i, `<html$1><head>${csp}</head>`)
            } else {
              section.output = current
            }
          })
        } catch {
          /* ignore unusual package layouts */
        }

        try {
          const nav = await book.loaded.navigation
          const flat = flattenToc(nav?.toc ?? []).map((entry) => ({ ...entry, href: resolveTocHref(book, entry.href) }))
          chapterMapRef.current = new Map(flat.map((t) => [baseName(t.href), t.label]))
          setToc(flat)
        } catch {
          /* books without a nav document */
        }

        const bootViewportWidth = Math.max(1, window.innerWidth - 120)
        const bootSingle = s.spread === 'single' || (s.spread === 'auto' && bootViewportWidth < MIN_SPREAD_WIDTH)
        const rendition: any = book.renderTo(viewer, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: bootSingle ? 'none' : 'auto',
          minSpreadWidth: MIN_SPREAD_WIDTH,
          gap: 96,
          // WKWebView will not run parent-installed iframe interaction
          // listeners with only allow-same-origin. Allow scripts so text
          // selection, note-icon hover and link handling work, while the
          // injected CSP still blocks all scripts bundled in the EPUB.
          allowScriptedContent: true,
        })
        renditionRef.current = rendition
        scrollContainer = rendition.manager?.container as HTMLElement | undefined
        scrollContainer?.addEventListener('scroll', onNoteScroll, { passive: true })

        const applyStyles = () => {
          const current = settingsRef.current
          try {
            rendition.getContents().forEach((c: any) => installContentStyles(c, current, PALETTES[current.theme]))
          } catch {
            /* ignore */
          }
        }

        const openContentLink = (contents: any, event: MouseEvent, anchor: HTMLAnchorElement) => {
          const rawHref = anchor.getAttribute('href')?.trim()
          if (!rawHref) return

          let target: string | null = null
          let external: string | null = null
          try {
            const currentSection =
              contents?.section ??
              (typeof contents?.sectionIndex === 'number' ? book?.spine?.get?.(contents.sectionIndex) : null)
            const currentHref = String(currentSection?.href ?? '')
            const packagePath = String(book?.path?.path ?? '')
            const currentPath =
              currentHref && packagePath && book?.path?.resolve
                ? book.path.resolve(currentHref)
                : currentHref
            const base = new URL(currentPath || '', 'https://epub.local/')
            const resolved = new URL(rawHref, base)
            if (resolved.origin === 'https://epub.local') {
              const absolutePath = resolved.pathname.replace(/^\//, '')
              const hash = resolved.hash || ''
              const rawPath = rawHref.split('#')[0]
              const candidates: string[] = [absolutePath]
              // Some EPUBs write links relative to the OPF rather than the
              // current document. Add that form as a compatibility fallback.
              try {
                if (rawPath) candidates.push(book.path.resolve(rawPath))
              } catch {
                /* ignore malformed root-relative link */
              }
              if (rawPath) candidates.push(rawPath)

              let relative = ''
              for (const candidate of candidates) {
                const fromPackage =
                  packagePath && book?.path?.relative
                    ? book.path.relative(candidate)
                    : candidate
                try {
                  const section = book?.spine?.get?.(fromPackage)
                  if (section?.href) {
                    relative = fromPackage
                    break
                  }
                } catch {
                  /* try next candidate */
                }
                if (!relative) relative = fromPackage
              }
              target = `${relative}${hash}`
            } else if (/^(https?|mailto|tel):/i.test(resolved.protocol)) {
              external = resolved.href
            }
          } catch {
            // Let the usual anchor defaults handle malformed/exotic URLs.
          }

          if (external) {
            event.preventDefault()
            event.stopPropagation()
            try {
              window.open(external, '_blank', 'noopener,noreferrer')
            } catch {
              /* external handler unavailable in this host */
            }
            return
          }
          if (!target) return

          event.preventDefault()
          event.stopPropagation()
          setSelection(null)
          rendition.display(target).catch(() => setToast('无法跳转到该章节'))
        }

        rendition.hooks.content.register((contents: any) => {
          installContentStyles(contents, settingsRef.current, PALETTES[settingsRef.current.theme])
          const doc: Document | undefined = contents?.document
          if (!doc || (doc as any).__edgeReaderLinksBound) return
          ;(doc as any).__edgeReaderLinksBound = true
          doc.addEventListener(
            'click',
            (event: MouseEvent) => {
              const target = event.target as Element | null
              const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
              if (!anchor) return
              const href = anchor.getAttribute('href')?.trim() ?? ''
              if (!href || /^(javascript:|data:)/i.test(href)) return
              openContentLink(contents, event, anchor)
            },
            true,
          )

          // Events inside the chapter iframe do not bubble into the parent
          // document. Forward the interactions the reader chrome and keyboard
          // shortcuts need so the top bar wakes and keys keep turning pages.
          const notify = () => window.dispatchEvent(new Event('edge-reader-wake'))
          doc.addEventListener('pointerdown', notify, true)
          doc.addEventListener('pointermove', notify, { capture: true, passive: true })
          doc.addEventListener('wheel', notify, { capture: true, passive: true })

          // A highlight's note icon lives in the parent overlay so it can sit
          // outside the paginated iframe. Hit-test pointer movement here to
          // reveal that icon only while the corresponding highlight is hovered.
          const handleNoteHover = (event: PointerEvent | MouseEvent) => {
            const hovered = notePinsRef.current.find(
              (pin) =>
                pin.doc === doc &&
                pin.rects.some(
                  (rect) =>
                    event.clientX >= rect.left &&
                    event.clientX <= rect.right &&
                    event.clientY >= rect.top &&
                    event.clientY <= rect.bottom,
                ),
            )
            if (hovered) {
              cancelNoteHoverClear()
              setNoteHover(hovered.id)
            } else {
              scheduleNoteHoverClear()
            }
          }
          doc.addEventListener('pointermove', handleNoteHover, { passive: true })
          // Older WebKit builds do not emit pointer events inside the epub iframe.
          doc.addEventListener('mousemove', handleNoteHover, { passive: true })
          doc.addEventListener('pointerleave', scheduleNoteHoverClear)
          doc.addEventListener('mouseleave', scheduleNoteHoverClear)

          doc.addEventListener(
            'keydown',
            (event: KeyboardEvent) => {
              const target = event.target as Element | null
              if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
              const key = event.key
              const lower = key.toLowerCase()
              const relevant =
                key === 'ArrowRight' || key === 'ArrowLeft' || key === 'PageDown' || key === 'PageUp' ||
                key === ' ' || key === 'Escape' || lower === 'f' || lower === 'b' || lower === 't' ||
                ((event.ctrlKey || event.metaKey) && lower === 'f')
              if (!relevant) return
              if (key === ' ' && target?.closest?.('a[href], button')) return
              const forwarded = new KeyboardEvent('keydown', {
                key,
                code: event.code,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                bubbles: true,
                cancelable: true,
              })
              window.dispatchEvent(forwarded)
              if (forwarded.defaultPrevented) {
                event.preventDefault()
                event.stopPropagation()
              }
            },
            true,
          )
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
          scheduleNotePinsRef.current()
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
          scheduleNotePinsRef.current()
        })

        try {
          await rendition.display(st.location || undefined)
        } catch {
          // A stale CFI from an older layout must not make the book unopenable.
          await rendition.display()
          setToast('上次的阅读位置已失效，已回到开头')
        }
        if (disposed) return

        // Re-apply stored highlights once the first page is on screen.
        for (const h of st.highlights ?? []) {
          try {
            rendition.annotations.highlight(h.cfi, {}, undefined, 'er-hl', {
              fill: h.color,
              'fill-opacity': '0.24',
              'mix-blend-mode': 'multiply',
            })
          } catch {
            /* ignore broken cfi */
          }
        }

        scheduleNotePinsRef.current()
        bootedRef.current = true
        setBooted(true)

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
        scrollContainer?.removeEventListener('scroll', onNoteScroll)
      } catch {
        /* ignore */
      }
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

  const clearTurns = useCallback(() => {
    const pending = turnQueue.current
    turnQueue.current = []
    pending.forEach((job) => job.resolve(false))
  }, [])

  const repaginate = useCallback(() => {
    const rendition = renditionRef.current
    if (!rendition || !bootedRef.current) return
    // A queued page turn must not fire after a reflow moved the reader.
    clearTurns()
    const cfi = locRef.current.cfi
    try {
      rendition.manager.resize()
      if (cfi) rendition.display(cfi)
    } catch {
      /* ignore */
    }
  }, [clearTurns])

  useEffect(() => {
    if (!bootedRef.current) return
    const rendition = renditionRef.current
    if (!rendition) return
    try {
      rendition.spread(effectiveSingle ? 'none' : 'auto')
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(repaginate, 90)
    return () => window.clearTimeout(t)
  }, [settings.fontSize, settings.lineHeight, settings.font, settings.measure, settings.spread, settings.fontSource, effectiveSingle, viewportWidth, repaginate])

  useEffect(() => {
    applyContentStyles()
  }, [settings.theme, settings.fontSize, settings.lineHeight, settings.font, settings.justify, settings.indent, settings.fontSource, applyContentStyles])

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


  // Reflow both on width changes and on the auto-spread threshold. Debounce
  // so dragging a window edge does not continuously tear down pagination.
  useEffect(() => {
    let timer = 0
    const sync = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setViewportWidth(window.innerWidth), 120)
    }
    window.addEventListener('resize', sync)
    return () => {
      window.removeEventListener('resize', sync)
      window.clearTimeout(timer)
    }
  }, [])

  // ------------------------------------------------------------- paging ----
  interface TurnJob {
    dir: 1 | -1
    rapid: boolean
    resolve: (ok: boolean) => void
  }
  const draining = useRef(false)

  const doTurn = useCallback(async (dir: 1 | -1, rapid: boolean): Promise<boolean> => {
    const rendition = renditionRef.current
    if (!rendition) return false
    if (dir > 0 && locRef.current.atEnd) return false
    if (dir < 0 && locRef.current.atStart) return false

    const shouldAnimate = !rapid && !prefersReducedMotion()
    const manager = rendition.manager as any
    const container = manager?.container as HTMLElement | undefined
    const delta = Number(manager?.layout?.delta)
    const canTrackStep =
      !!container &&
      Number.isFinite(delta) &&
      delta > 0 &&
      manager.isPaginated === true &&
      manager.settings?.axis === 'horizontal' &&
      manager.settings?.direction !== 'rtl' &&
      (dir > 0
        ? container.scrollLeft + container.offsetWidth + delta <= container.scrollWidth + 1
        : container.scrollLeft > 0)

    if (shouldAnimate && canTrackStep && container) {
      const startScroll = container.scrollLeft
      let finished = false
      try {
        await animatePageScroll(container, dir > 0 ? delta : -delta)
        manager.scrollLeft = container.scrollLeft
        finished = true
      } catch {
        container.scrollLeft = startScroll
      }
      if (finished) {
        await rendition.reportLocation()
        return true
      }
    }

    // A chapter boundary replaces the iframe, so there is no single live scroll
    // track to animate. Fade the text while the continuous paper stays put.
    let turned = false
    try {
      if (shouldAnimate) {
        const viewer = viewerRef.current
        if (viewer) {
          await fadePageContent(viewer, async () => {
            if (dir > 0) await rendition.next()
            else await rendition.prev()
          })
          turned = true
        }
      }
      if (!turned) {
        if (dir > 0) await rendition.next()
        else await rendition.prev()
        turned = true
      }
    } catch {
      /* epub.js throws while a book is being torn down */
    }

    if (!turned) return false
    await rendition.reportLocation()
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
    window.addEventListener('edge-reader-wake', wake)
    wake()
    return () => {
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
      window.removeEventListener('wheel', wake)
      window.removeEventListener('edge-reader-wake', wake)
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
      const key = e.key
      const lower = key.toLowerCase()
      const primary = e.ctrlKey || e.metaKey
      // Escape must work even while a panel input has focus.
      if (key === 'Escape') {
        if (panel) setPanel(null)
        else if (inkActive) setInkActive(false)
        else if (selection) setSelection(null)
        return
      }
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'BUTTON' || el.isContentEditable)) return
      if (primary && lower === 'f') {
        e.preventDefault()
        setPanel('search')
        return
      }
      // Leave Command/Control/Alt combinations to the host application/menu.
      if (primary || e.altKey) return
      if (key === 'ArrowRight' || key === 'PageDown' || (key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        void turn(1)
      } else if (key === 'ArrowLeft' || key === 'PageUp' || (key === ' ' && e.shiftKey)) {
        e.preventDefault()
        void turn(-1)
      } else if (lower === 'f') {
        void toggleFullscreen()
      } else if (lower === 'b') {
        toggleBookmark()
      } else if (lower === 't') {
        setPanel((p) => (p === 'toc' ? null : 'toc'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, inkActive, selection, turn, loc.cfi])

  function updateSettings(patch: Partial<ReaderSettings>) {
    if (settingsScope === 'book') {
      setSettingsOverride((prev) => ({ ...(prev ?? {}), ...patch }))
      setSettings((prev) => normalizeSettings({ ...prev, ...patch }))
      return
    }
    setGlobalSettings((prev) => {
      const epub = normalizeSettings({ ...prev.epub, ...patch })
      void saveGlobalSettings({ ...prev, epub }).catch(() => {})
      return { ...prev, epub }
    })
    setSettings((prev) => normalizeSettings({ ...prev, ...patch }))
  }

  function resetSettings() {
    if (settingsScope === 'book') {
      setSettingsOverride(null)
      setSettingsScope('global')
      setSettings(normalizeSettings(globalSettings.epub))
      setToast('已恢复为全局设置')
      return
    }
    const epub = normalizeSettings(DEFAULT_SETTINGS)
    setGlobalSettings((prev) => {
      void saveGlobalSettings({ ...prev, epub }).catch(() => {})
      return { ...prev, epub }
    })
    setSettings(epub)
    setToast('已恢复默认设置')
  }

  function changeSettingsScope(next: 'global' | 'book') {
    if (next === settingsScope) return
    if (next === 'book') {
      setSettingsOverride({ ...settings })
      setSettingsScope('book')
      setToast('这本书开始使用独立设置')
      return
    }
    setSettingsOverride(null)
    setSettingsScope('global')
    setSettings(normalizeSettings(globalSettings.epub))
    setToast('已改为跟随全局设置')
  }

  async function toggleFullscreen() {
    try {
      await toggleNativeFullscreen()
    } catch {
      /* Fullscreen may be unavailable in the current host. */
    }
  }

  // ------------------------------------------------------------- actions ---
  const bookmarked = useMemo(() => bookmarks.some((b) => b.cfi === loc.cfi), [bookmarks, loc.cfi])

  function toggleBookmark() {
    if (!loc.cfi) return
    const cfi = loc.cfi
    const exists = bookmarksRef.current.some((b) => b.cfi === cfi)
    if (exists) {
      setBookmarks((prev) => prev.filter((b) => b.cfi !== cfi))
      setToast('已移除书签')
      return
    }
    const bookmark: Bookmark = {
      id: uid(),
      cfi,
      label: `${loc.chapter || '当前位置'} · 第 ${loc.page}/${loc.total} 页`,
      chapter: loc.chapter,
      percent: loc.percent,
      createdAt: Date.now(),
    }
    setBookmarks((prev) => [bookmark, ...prev])
    setToast('已添加书签')
  }

  function jumpTo(target?: string | null) {
    const rendition = renditionRef.current
    if (!rendition || !target) return
    clearTurns()
    window.clearTimeout(searchTimer.current)
    searchToken.current += 1
    setSearching(false)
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
        'fill-opacity': '0.24',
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
    setEditingNoteId((current) => (current === id ? null : current))
    setHighlights((prev) => prev.filter((h) => h.id !== id))
  }

  function saveHighlightNote(id: string, note: string, color: string) {
    setHighlights((prev) =>
      prev.map((highlight) =>
        highlight.id === id
          ? {
              ...highlight,
              color,
              note: note || undefined,
              noteUpdatedAt: Date.now(),
            }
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
      searchToken.current += 1
      setResults([])
      setSearching(false)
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

  function scheduleSearch(query: string) {
    setSearchQuery(query)
    window.clearTimeout(searchTimer.current)
    if (!query.trim()) {
      searchToken.current += 1
      setResults([])
      setSearching(false)
      return
    }
    searchTimer.current = window.setTimeout(() => void runSearch(query), 260)
  }

  useEffect(
    () => () => {
      window.clearTimeout(searchTimer.current)
      searchToken.current += 1
    },
    [],
  )

  // ------------------------------------------------------------ rendering ---
  const pageKey = loc.cfi ?? ''
  const bookWidth = effectiveSingle ? Math.min(MEASURES[settings.measure], 780) : MEASURES[settings.measure]

  /** Find the text block under a normalized viewer point and its CFI. */
  const locateAnchor = useCallback((x: number, y: number): { anchor: string; anchorBox: { x: number; y: number; w: number; h: number } } | null => {
    const rendition = renditionRef.current
    const wrap = viewerRef.current?.parentElement as HTMLElement | null
    if (!rendition || !wrap) return null
    const wrapRect = wrap.getBoundingClientRect()
    if (!wrapRect.width || !wrapRect.height) return null
    const pageX = wrapRect.left + x * wrapRect.width
    const pageY = wrapRect.top + y * wrapRect.height
    for (const contents of rendition.getContents() as any[]) {
      const doc = contents.document as Document | undefined
      const frame = contents.window?.frameElement as HTMLElement | null
      if (!doc || !frame) continue
      const frameRect = frame.getBoundingClientRect()
      if (pageX < frameRect.left || pageX > frameRect.right || pageY < frameRect.top || pageY > frameRect.bottom) continue
      // caretRangeFromPoint picks the paragraph under the pen even when the
      // point is in padding/whitespace; elementFromPoint can return the wide
      // chapter wrapper, whose box would ruin the normalized coordinates.
      let block: Element | null = null
      try {
        const caret = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(
          pageX - frameRect.left,
          pageY - frameRect.top,
        )
        const node = caret?.startContainer
        const element = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null)
        block = (element?.closest('p, li, blockquote, pre, td, h1, h2, h3, h4, h5, h6') as Element | null) ?? null
      } catch {
        block = null
      }
      if (!block) {
        const element = doc.elementFromPoint(pageX - frameRect.left, pageY - frameRect.top)
        block = (element?.closest('p, li, blockquote, pre, td, h1, h2, h3, h4, h5, h6') as Element | null) ?? null
      }
      if (!block) continue
      let anchor = ''
      try {
        anchor = contents.cfiFromNode(block)
      } catch {
        anchor = ''
      }
      if (!anchor) continue
      const range = doc.createRange()
      range.selectNodeContents(block)
      const rect = range.getBoundingClientRect()
      if (!rect.width || !rect.height || rect.width > wrapRect.width * 1.6) continue
      return {
        anchor,
        anchorBox: {
          x: (frameRect.left + rect.left - wrapRect.left) / wrapRect.width,
          y: (frameRect.top + rect.top - wrapRect.top) / wrapRect.height,
          w: rect.width / wrapRect.width,
          h: rect.height / wrapRect.height,
        },
      }
    }
    return null
  }, [])

  const projectAnchors = useCallback(async () => {
    const rendition = renditionRef.current
    const wrap = viewerRef.current?.parentElement as HTMLElement | null
    if (!rendition || !wrap) return
    const anchors = Array.from(
      new Set(
        Object.values(inkRef.current)
          .flat()
          .map((stroke) => stroke.anchor)
          .filter((value): value is string => !!value),
      ),
    )
    if (!anchors.length) {
      setInkProjection({})
      return
    }
    const wrapRect = wrap.getBoundingClientRect()
    const contentsList = rendition.getContents() as any[]
    const next: Record<string, { x: number; y: number; w: number; h: number }> = {}
    for (const anchor of anchors) {
      try {
        // Resolve the stored CFI against the live iframe document. book.getRange()
        // reads from epub.js's detached source document, which has no layout and
        // never matches rendition.getContents(), so every stroke stayed stuck at
        // its original anchorBox on every page.
        const cfi = new EpubCFI(anchor)
        const content = contentsList.find((item) => item.sectionIndex === cfi.spinePos)
        const frame = content?.window?.frameElement as HTMLElement | null
        const doc = content?.document as Document | undefined
        if (!content || !doc || !frame) continue
        let range = content.range(cfi) as Range | null
        if (!range) continue
        if (range.collapsed) {
          // Ink anchors are point CFIs on the text block, so expand to its box.
          const node = range.startContainer
          const element = node.nodeType === 1 ? (node as Element) : node.parentElement
          const block = element?.closest('p, li, blockquote, pre, td, h1, h2, h3, h4, h5, h6') ?? element
          if (!block) continue
          range = doc.createRange()
          range.selectNodeContents(block)
        }
        const frameRect = frame.getBoundingClientRect()
        const rect = range.getBoundingClientRect()
        if (!rect.width || !rect.height || rect.width > wrapRect.width * 1.6) continue
        next[anchor] = {
          x: (frameRect.left + rect.left - wrapRect.left) / wrapRect.width,
          y: (frameRect.top + rect.top - wrapRect.top) / wrapRect.height,
          w: rect.width / wrapRect.width,
          h: rect.height / wrapRect.height,
        }
      } catch {
        /* section not loaded yet */
      }
    }
    setInkProjection(next)
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void projectAnchors(), 220)
    return () => window.clearTimeout(timer)
  }, [loc.cfi, settings.fontSize, settings.lineHeight, settings.font, settings.measure, settings.spread, viewportWidth, ink, projectAnchors])

  const pageStrokes = useMemo(() => {
    const out: InkStroke[] = []
    for (const [key, strokes] of Object.entries(ink)) {
      for (const stroke of strokes) {
        if (!stroke.anchor || !stroke.anchorBox) {
          // Strokes drawn before 0.1.4 have no anchor and stay page-keyed.
          if (key === pageKey) out.push(stroke)
          continue
        }
        const old = stroke.anchorBox
        // Without a live projection, only fall back on the page the stroke was
        // drawn on; otherwise strokes from other sections would reappear on every page.
        const box = inkProjection[stroke.anchor] ?? (key === pageKey ? old : undefined)
        if (!box || !old.w || !old.h) continue
        const points = stroke.points.map((value, index) =>
          index % 2 === 0
            ? box.x + ((value - old.x) / old.w) * box.w
            : box.y + ((value - old.y) / old.h) * box.h,
        )
        out.push({ ...stroke, points })
      }
    }
    return out.length ? out : EMPTY_STROKES
  }, [ink, pageKey, inkProjection])

  const noteItems = useMemo(
    () =>
      highlights.map((highlight) => ({
        id: highlight.id,
        quote: highlight.text,
        color: highlight.color,
        note: highlight.note,
        meta: relTime(highlight.createdAt),
        createdAt: highlight.createdAt,
        updatedAt: highlight.noteUpdatedAt,
      })),
    [highlights],
  )

  const bookmarkItems = useMemo(
    () =>
      bookmarks.map((bookmark) => ({
        id: bookmark.id,
        title: bookmark.chapter || '当前位置',
        meta: `${bookmark.label} · ${pct(bookmark.percent)}`,
      })),
    [bookmarks],
  )

  function jumpToNoteItem(id: string) {
    const highlight = highlights.find((item) => item.id === id)
    if (highlight) {
      jumpTo(highlight.cfi)
      return
    }
    const bookmark = bookmarks.find((item) => item.id === id)
    if (bookmark) jumpTo(bookmark.cfi)
  }

  function commitStrokes(strokes: InkStroke[]) {
    if (!pageKey) return
    const prepared = strokes.map((stroke) => {
      if (stroke.anchor || stroke.points.length < 2) return stroke
      const located = locateAnchor(stroke.points[0], stroke.points[1])
      return located ? { ...stroke, ...located } : stroke
    })
    setInk((prev) => {
      const next = { ...prev }
      if (prepared.length) next[pageKey] = prepared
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
                className={`icon-btn ${panel === 'search' ? 'on' : ''}`}
                onClick={() => setPanel((p) => (p === 'search' ? null : 'search'))}
                title={`搜索 (${shortcutLabel('F')})`}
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
              <div
                className={`book ${inkActive ? 'inking' : ''}`}
                style={{ '--reader-measure': `${bookWidth}px` } as CSSProperties}
              >
                <button className="page-hit left" onClick={() => void turn(-1)} aria-label="上一页" tabIndex={-1} />
                <button className="page-hit right" onClick={() => void turn(1)} aria-label="下一页" tabIndex={-1} />
                <div className="viewer-wrap">
                  <div className="viewer" ref={viewerRef} />
                  <InkLayer
                    active={inkActive}
                    strokes={pageStrokes}
                    tool={inkTool}
                    color={inkColor}
                    width={inkWidth}
                    onCommit={commitStrokes}
                  />
                  <div className="reader-note-pins">
                    {notePins.map((pin) => {
                      const visible = pin.hasNote || hoveredNoteId === pin.id
                      return (
                        <button
                          key={pin.id}
                          className={`reader-note-pin ${pin.hasNote ? 'has-note' : ''} ${visible ? 'visible' : ''}`}
                          style={{ left: pin.x, top: pin.y }}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => {
                            cancelNoteHoverClear()
                            setNoteHover(pin.id)
                          }}
                          onMouseLeave={scheduleNoteHoverClear}
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            openNote(pin.id)
                          }}
                          title={pin.hasNote ? '编辑笔记' : '添加笔记'}
                          aria-label={pin.hasNote ? '编辑笔记' : '添加笔记'}
                        >
                          <Icon name="note" size={11} />
                        </button>
                      )
                    })}
                  </div>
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
              scope={settingsScope}
              onScopeChange={changeSettingsScope}
              onChange={updateSettings}
              onReset={resetSettings}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'search' && (
            <SearchPanel
              query={searchQuery}
              onQuery={scheduleSearch}
              results={results}
              searching={searching}
              progress={searchProgress}
              onJump={(hit) => jumpTo(hit.cfi)}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === 'notes' && (
            <NotesPanel
              bookmarks={bookmarkItems}
              items={noteItems}
              colors={HIGHLIGHT_COLORS}
              editingId={editingNoteId}
              initialTab={highlights.some((highlight) => highlight.note?.trim()) ? 'notes' : 'highlights'}
              emptyHint="选中正文里的文字，点击颜色即可高亮；高亮末尾的笔记图标可以写下自己的理解与感悟。"
              onJump={jumpToNoteItem}
              onEdit={setEditingNoteId}
              onSave={saveHighlightNote}
              onDelete={removeHighlight}
              onDeleteBookmark={removeBookmark}
              onClose={() => {
                setPanel(null)
                setEditingNoteId(null)
              }}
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
