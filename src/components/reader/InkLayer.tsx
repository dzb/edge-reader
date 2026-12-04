import { useCallback, useEffect, useRef } from 'react'
import type { InkStroke } from '../../types'
import type { InkTool } from './InkToolbar'

interface Props {
  active: boolean
  strokes: InkStroke[]
  tool: InkTool
  color: string
  width: number
  onCommit: (strokes: InkStroke[]) => void
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: InkStroke, w: number, h: number) {
  const pts = stroke.points
  if (pts.length < 2) return
  ctx.save()
  ctx.strokeStyle = stroke.color
  ctx.fillStyle = stroke.color
  ctx.lineWidth = stroke.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalAlpha = stroke.tool === 'marker' ? 0.22 : 1

  if (pts.length === 2) {
    ctx.beginPath()
    ctx.arc(pts[0] * w, pts[1] * h, Math.max(0.7, stroke.width / 2), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }

  ctx.beginPath()
  ctx.moveTo(pts[0] * w, pts[1] * h)
  for (let i = 2; i < pts.length - 2; i += 2) {
    const cx = pts[i] * w
    const cy = pts[i + 1] * h
    const nx = (pts[i] * w + pts[i + 2] * w) / 2
    const ny = (pts[i + 1] * h + pts[i + 3] * h) / 2
    ctx.quadraticCurveTo(cx, cy, nx, ny)
  }
  const last = pts.length - 2
  ctx.lineTo(pts[last] * w, pts[last + 1] * h)
  ctx.stroke()
  ctx.restore()
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  if (!dx && !dy) return Math.hypot(px - x1, py - y1)
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

export default function InkLayer({ active, strokes, tool, color, width, onCommit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef({ w: 1, h: 1 })
  const strokesRef = useRef<InkStroke[]>(strokes)
  const draftRef = useRef<InkStroke | null>(null)
  const drawingRef = useRef(false)

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const { w, h } = sizeRef.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const dpr = canvas.width / Math.max(1, w)
    ctx.scale(dpr, dpr)
    for (const s of strokesRef.current) drawStroke(ctx, s, w, h)
    if (draftRef.current) drawStroke(ctx, draftRef.current, w, h)
  }, [])

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    if (!box || !canvas) return
    const resize = () => {
      const rect = box.getBoundingClientRect()
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      sizeRef.current = { w: Math.max(1, rect.width), h: Math.max(1, rect.height) }
      canvas.width = Math.round(rect.width * dpr)
      canvas.height = Math.round(rect.height * dpr)
      canvas.style.width = `${rect.width}px`
      canvas.style.height = `${rect.height}px`
      redraw()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(box)
    return () => ro.disconnect()
  }, [redraw])

  useEffect(() => {
    strokesRef.current = strokes
    draftRef.current = null
    redraw()
  }, [strokes, redraw])

  useEffect(() => {
    redraw()
  }, [redraw, active])

  function point(e: React.PointerEvent): [number, number] {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))]
  }

  function eraseAt(nx: number, ny: number) {
    const { w, h } = sizeRef.current
    const px = nx * w
    const py = ny * h
    const threshold = 13
    const kept = strokesRef.current.filter((s) => {
      const pts = s.points
      for (let i = 0; i + 3 < pts.length; i += 2) {
        if (distToSegment(px, py, pts[i] * w, pts[i + 1] * h, pts[i + 2] * w, pts[i + 3] * h) < threshold) return false
      }
      return true
    })
    if (kept.length !== strokesRef.current.length) {
      strokesRef.current = kept
      onCommit(kept)
      redraw()
    }
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!active) return
    e.preventDefault()
    ;(e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId)
    const [nx, ny] = point(e)
    if (tool === 'eraser') {
      drawingRef.current = true
      eraseAt(nx, ny)
      return
    }
    drawingRef.current = true
    draftRef.current = {
      id: `s-${Date.now()}-${Math.round(Math.random() * 1e4)}`,
      tool,
      color,
      width: tool === 'marker' ? width * 3.2 : width,
      points: [nx, ny],
    }
    redraw()
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!active || !drawingRef.current) return
    const [nx, ny] = point(e)
    if (tool === 'eraser') {
      eraseAt(nx, ny)
      return
    }
    const draft = draftRef.current
    if (!draft) return
    const n = draft.points.length
    const dx = (nx - draft.points[n - 2]) * sizeRef.current.w
    const dy = (ny - draft.points[n - 1]) * sizeRef.current.h
    if (dx * dx + dy * dy < 2.2) return
    draft.points.push(nx, ny)
    redraw()
  }

  function onUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!active) return
    try {
      ;(e.currentTarget as HTMLCanvasElement).releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    drawingRef.current = false
    const draft = draftRef.current
    draftRef.current = null
    if (draft && draft.points.length >= 2) {
      const next = [...strokesRef.current, draft]
      strokesRef.current = next
      onCommit(next)
    }
    redraw()
  }

  return (
    <div ref={boxRef} className={`ink-layer ${active ? 'armed' : ''}`} aria-hidden={!active}>
      <canvas
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ cursor: tool === 'eraser' ? 'cell' : 'crosshair', pointerEvents: active ? 'auto' : 'none' }}
      />
    </div>
  )
}
