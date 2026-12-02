import { useEffect, useRef, useState } from 'react'
import type { PDFDocument } from '../../lib/pdf'
import { pdfjs } from '../../lib/pdf'
import type { InkStroke, PdfHighlight, PdfRect } from '../../types'
import InkLayer from '../reader/InkLayer'
import type { InkTool } from '../reader/InkToolbar'

export interface PdfSelection {
  page: number
  text: string
  rects: PdfRect[]
  clientRect: { x: number; y: number; width: number; height: number }
}

interface Props {
  pdf: PDFDocument
  pageNumber: number
  width: number
  height: number
  scale: number
  visible: boolean
  inkActive: boolean
  inkTool: InkTool
  inkColor: string
  inkWidth: number
  strokes: InkStroke[]
  highlights: PdfHighlight[]
  searchQuery: string
  ttsText: string
  onInkCommit: (page: number, strokes: InkStroke[]) => void
  onSelect: (selection: PdfSelection | null) => void
  onVisiblePage: (page: number) => void
}

function markSpans(container: HTMLElement, needle: string, className: string) {
  container.querySelectorAll(`.${className}`).forEach((el) => el.classList.remove(className))
  // Match across text runs: pdf.js splits a line into many short spans, so a
  // per-span `includes()` misses words that straddle two runs and any phrase
  // containing a space. Whitespace is ignored on both sides so wrapped lines
  // still match; NFKC folds CJK compatibility characters.
  const query = needle.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
  if (!query) return
  const owners: { span: Element; start: number; end: number }[] = []
  let combined = ''
  container.querySelectorAll('span').forEach((span) => {
    const text = (span.textContent || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
    if (!text) return
    const start = combined.length
    combined += text
    owners.push({ span, start, end: combined.length })
  })
  if (!combined) return
  let from = 0
  while (from < combined.length) {
    const at = combined.indexOf(query, from)
    if (at < 0) break
    const end = at + query.length
    for (const owner of owners) {
      if (owner.start < end && owner.end > at) owner.span.classList.add(className)
    }
    from = end
  }
}

export default function PdfPageView({
  pdf,
  pageNumber,
  width,
  height,
  scale,
  visible,
  inkActive,
  inkTool,
  inkColor,
  inkWidth,
  strokes,
  highlights,
  searchQuery,
  ttsText,
  onInkCommit,
  onSelect,
  onVisiblePage,
}: Props) {
  const pageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const renderedFor = useRef('')
  const renderTask = useRef<any>(null)
  const textLayerRef = useRef<any>(null)
  const [ready, setReady] = useState(0)

  const key = `${scale}`

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const render = async () => {
      try {
        const page = await pdf.getPage(pageNumber)
        if (cancelled) return
      const viewport = page.getViewport({ scale })
      // A 5× zoom on a large page at DPR 2 can ask for hundreds of megapixels,
      // which silently blanks the canvas or kills the renderer. Cap the backing
      // store and let the browser scale the bitmap instead.
      const MAX_CANVAS_PIXELS = 16_000_000
      const baseDpr = Math.min(2, window.devicePixelRatio || 1)
      const wanted = viewport.width * viewport.height * baseDpr * baseDpr
      const ratio = wanted > MAX_CANVAS_PIXELS ? Math.max(0.25, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height))) : baseDpr
      const renderViewport = ratio !== 1 ? page.getViewport({ scale: scale * ratio }) : viewport
      const canvas = canvasRef.current
      const textEl = textRef.current
      if (!canvas || !textEl) return

      canvas.width = Math.max(1, Math.floor(renderViewport.width))
      canvas.height = Math.max(1, Math.floor(renderViewport.height))
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      // A second render on the same canvas while one is in flight never settles;
      // cancel the previous task first.
      try {
        renderTask.current?.cancel?.()
      } catch {
        /* ignore */
      }
      const task = page.render({
        canvasContext: ctx,
        canvas,
        viewport: renderViewport,
      })
      renderTask.current = task
      try {
        await task.promise
      } catch {
        return
      }
      if (cancelled) return
      try {
        textLayerRef.current?.cancel?.()
      } catch {
        /* ignore */
      }
      textLayerRef.current = null
      textEl.innerHTML = ''
      textEl.style.setProperty('--scale-factor', String(scale))
      textEl.style.setProperty('--total-scale-factor', String(scale))
      textEl.style.setProperty('--user-unit', '1')
      try {
        const content = await page.getTextContent()
        if (cancelled) return
        const layer = new pdfjs.TextLayer({
          textContentSource: content,
          container: textEl,
          viewport,
        })
        textLayerRef.current = layer
        await layer.render()
      } catch {
        /* text layer is optional */
      }
      if (cancelled) return
      renderedFor.current = key
      setReady((n) => n + 1)
      } catch {
        /* render cancelled or the page failed */
      }
    }
    void render()
    return () => {
      cancelled = true
      try {
        textLayerRef.current?.cancel?.()
      } catch {
        /* ignore */
      }
      textLayerRef.current = null
      try {
        renderTask.current?.cancel?.()
      } catch {
        /* ignore */
      }
      renderTask.current = null
    }
  }, [pdf, pageNumber, scale, visible, key])

  useEffect(() => {
    const el = textRef.current
    if (!el || !ready) return
    markSpans(el, searchQuery, 'pdf-hit')
    markSpans(el, ttsText, 'pdf-tts')
  }, [ready, searchQuery, ttsText])

  function handleMouseUp() {
    const sel = window.getSelection()
    const pageEl = pageRef.current
    const textEl = textRef.current
    if (!sel || sel.isCollapsed || !pageEl || !textEl) return
    const range = sel.getRangeAt(0)
    if (!textEl.contains(range.commonAncestorContainer)) return
    const text = sel.toString().trim()
    if (!text) return
    const pageRect = pageEl.getBoundingClientRect()
    const rects: PdfRect[] = []
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 1 || r.height < 1) continue
      rects.push({
        x: (r.left - pageRect.left) / pageRect.width,
        y: (r.top - pageRect.top) / pageRect.height,
        w: r.width / pageRect.width,
        h: r.height / pageRect.height,
      })
    }
    if (!rects.length) return
    const bounds = range.getBoundingClientRect()
    onSelect({
      page: pageNumber,
      text,
      rects,
      clientRect: { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height },
    })
  }

  return (
    <div
      ref={pageRef}
      className={`pdf-page ${visible ? 'is-visible' : ''}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      data-page={pageNumber}
      onMouseUp={handleMouseUp}
    >
      <canvas ref={canvasRef} className="pdf-canvas" />
      <div className="pdf-highlights" aria-hidden="true">
        {highlights.map((h) => (
          <div key={h.id} className="pdf-hl-group">
            {h.rects.map((r, i) => (
              <span
                key={i}
                className="pdf-hl"
                style={{
                  left: `${r.x * 100}%`,
                  top: `${r.y * 100}%`,
                  width: `${r.w * 100}%`,
                  height: `${r.h * 100}%`,
                  background: h.color,
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div ref={textRef} className="textLayer" />
      <InkLayer
        active={inkActive}
        strokes={strokes}
        tool={inkTool}
        color={inkColor}
        width={inkWidth}
        onCommit={(next) => onInkCommit(pageNumber, next)}
      />
    </div>
  )
}
