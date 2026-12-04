import { useEffect, useRef, useState } from 'react'
import type { PDFDocument } from '../../lib/pdf'
import { pdfjs } from '../../lib/pdf'
import type { InkStroke, PdfHighlight, PdfRect } from '../../types'
import InkLayer from '../reader/InkLayer'
import { Icon } from '../Icon'
import type { InkTool } from '../reader/InkToolbar'

export interface PdfSelection {
  page: number
  text: string
  rects: PdfRect[]
  clientRect: { x: number; y: number; width: number; height: number }
}

interface CaretPoint {
  node: Node
  offset: number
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
  selected?: PdfSelection | null
  searchQuery: string
  ttsText: string
  onInkCommit: (page: number, strokes: InkStroke[]) => void
  onSelect: (selection: PdfSelection | null) => void
  onSelectingChange: (active: boolean) => void
  onNote: (id: string) => void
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
  selected,
  searchQuery,
  ttsText,
  onInkCommit,
  onSelect,
  onSelectingChange,
  onNote,
  onVisiblePage,
}: Props) {
  const pageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const renderedFor = useRef('')
  const renderTask = useRef<any>(null)
  const textLayerRef = useRef<any>(null)
  const selectingRef = useRef(false)
  const anchorRef = useRef<CaretPoint | null>(null)
  const dragSelectionRef = useRef<PdfSelection | null>(null)
  const [dragRects, setDragRects] = useState<PdfRect[]>([])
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
    if (!selected) setDragRects([])
  }, [selected])

  useEffect(() => {
    const el = textRef.current
    if (!el || !ready) return
    markSpans(el, searchQuery, 'pdf-hit')
    markSpans(el, ttsText, 'pdf-tts')
  }, [ready, searchQuery, ttsText])

  function caretAtPoint(clientX: number, clientY: number): CaretPoint | null {
    const textEl = textRef.current
    if (!textEl) return null
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    }
    let range: Range | null = null
    if (typeof doc.caretRangeFromPoint === 'function') {
      range = doc.caretRangeFromPoint(clientX, clientY)
    } else if (typeof doc.caretPositionFromPoint === 'function') {
      const position = doc.caretPositionFromPoint(clientX, clientY)
      if (position) {
        range = document.createRange()
        range.setStart(position.offsetNode, position.offset)
        range.collapse(true)
      }
    }
    if (!range || !textEl.contains(range.startContainer)) return null
    if (range.startContainer.nodeType !== Node.TEXT_NODE) return null
    return { node: range.startContainer, offset: range.startOffset }
  }

  function rangeBetween(anchor: CaretPoint, focus: CaretPoint): Range {
    const range = document.createRange()
    try {
      range.setStart(anchor.node, anchor.offset)
      range.setEnd(focus.node, focus.offset)
    } catch {
      const reversed = document.createRange()
      reversed.setStart(focus.node, focus.offset)
      reversed.setEnd(anchor.node, anchor.offset)
      return reversed
    }
    return range
  }

  function collectSelectionRects(range: Range, pageRect: DOMRect): PdfRect[] {
    const raw = Array.from(range.getClientRects())
      .filter((rect) => rect.width >= 1 && rect.height >= 1)
      .map((rect) => ({
        x: (rect.left - pageRect.left) / pageRect.width,
        y: (rect.top - pageRect.top) / pageRect.height,
        w: rect.width / pageRect.width,
        h: rect.height / pageRect.height,
      }))
      .filter((rect) => rect.w > 0 && rect.h > 0)
      .sort((a, b) => a.y - b.y || a.x - b.x)

    // Range#getClientRects can return several boxes for one visual line (one
    // per PDF text run), with tiny uncovered gaps between them. Group boxes by
    // line and merge near-adjacent intervals so the selection/highlight is one
    // continuous band instead of a broken strip.
    const groups: { top: number; bottom: number; rects: PdfRect[] }[] = []
    for (const rect of raw) {
      const bottom = rect.y + rect.h
      let group = groups.find((candidate) => {
        const overlap = Math.min(bottom, candidate.bottom) - Math.max(rect.y, candidate.top)
        return overlap >= Math.min(rect.h, candidate.bottom - candidate.top) * 0.5
      })
      if (!group) {
        group = { top: rect.y, bottom, rects: [] }
        groups.push(group)
      } else {
        group.top = Math.min(group.top, rect.y)
        group.bottom = Math.max(group.bottom, bottom)
      }
      group.rects.push(rect)
    }

    const rects: PdfRect[] = []
    for (const group of groups) {
      const line = group.rects.sort((a, b) => a.x - b.x)
      const height = Math.max(0.001, group.bottom - group.top)
      const tolerance = Math.min(0.025, Math.max(0.003, height * 1.2))
      let current: PdfRect | null = null
      for (const rect of line) {
        if (!current) {
          current = { ...rect }
          continue
        }
        const currentEnd = current.x + current.w
        if (rect.x <= currentEnd + tolerance) {
          const end = Math.max(currentEnd, rect.x + rect.w)
          current.w = end - current.x
          current.y = Math.min(current.y, rect.y)
          current.h = Math.max(current.y + current.h, rect.y + rect.h) - current.y
        } else {
          rects.push(current)
          current = { ...rect }
        }
      }
      if (current) rects.push(current)
    }
    return rects
  }

  function selectionForRange(range: Range): PdfSelection | null {
    const pageEl = pageRef.current
    const textEl = textRef.current
    if (!pageEl || !textEl || !textEl.contains(range.commonAncestorContainer)) return null
    const text = range.toString().trim()
    if (!text) return null
    const rects = collectSelectionRects(range, pageEl.getBoundingClientRect())
    if (!rects.length) return null
    const bounds = range.getBoundingClientRect()
    return {
      page: pageNumber,
      text,
      rects,
      clientRect: { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height },
    }
  }

  function selectionAtPoint(clientX: number, clientY: number): PdfSelection | null {
    const anchor = anchorRef.current
    if (!anchor) return null
    const focus = caretAtPoint(clientX, clientY)
    if (!focus) return null
    return selectionForRange(rangeBetween(anchor, focus))
  }

  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      if (!selectingRef.current) return
      event.preventDefault()
      const next = selectionAtPoint(event.clientX, event.clientY)
      if (!next) return
      dragSelectionRef.current = next
      setDragRects(next.rects)
    }
    const onUp = () => {
      if (!selectingRef.current) return
      selectingRef.current = false
      anchorRef.current = null
      onSelectingChange(false)
      setDragRects([])
      const next = dragSelectionRef.current
      dragSelectionRef.current = null
      if (next) onSelect(next)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [pageNumber, onSelect, onSelectingChange])

  function handleMouseDown(event: React.MouseEvent) {
    if (event.button !== 0) return
    onSelect(null)
    const anchor = caretAtPoint(event.clientX, event.clientY)
    if (!anchor) return
    event.preventDefault()
    anchorRef.current = anchor
    dragSelectionRef.current = null
    selectingRef.current = true
    setDragRects([])
    onSelectingChange(true)
  }

  return (
    <div
      ref={pageRef}
      className={`pdf-page ${visible ? 'is-visible' : ''}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      data-page={pageNumber}
      onMouseDown={handleMouseDown}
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
      <div className="pdf-selection-preview" aria-hidden="true">
        {(selected?.page === pageNumber ? selected.rects : dragRects).map((rect, index) => (
          <span
            key={index}
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.w * 100}%`,
              height: `${rect.h * 100}%`,
            }}
          />
        ))}
      </div>
      <div className="pdf-note-pins">
        {highlights.map((h) => {
          const last = h.rects[h.rects.length - 1]
          if (!last) return null
          const hasNote = !!h.note?.trim()
          return (
            <button
              key={h.id}
              className={`pdf-note-pin ${hasNote ? 'has-note' : ''}`}
              style={{ left: `${(last.x + last.w) * 100}%`, top: `${(last.y + last.h) * 100}%` }}
              onMouseDown={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                onNote(h.id)
              }}
              title={hasNote ? '编辑笔记' : '添加笔记'}
              aria-label={hasNote ? '编辑笔记' : '添加笔记'}
            >
              <Icon name="note" size={11} />
            </button>
          )
        })}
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
