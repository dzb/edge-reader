import { useEffect, useRef, useState } from 'react'

interface TipState {
  text: string
  x: number
  y: number
}

/**
 * One shared tooltip for every element that has a `title`. The native tooltip
 * is suppressed while ours is shown, then restored, so accessibility and the
 * fallback still work.
 */
export default function TooltipHost() {
  const [tip, setTip] = useState<TipState | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const target = useRef<HTMLElement | null>(null)
  const savedTitle = useRef('')

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current)
      if (target.current) {
        target.current.setAttribute('title', savedTitle.current)
        target.current = null
      }
      setTip(null)
    }

    const show = (el: HTMLElement) => {
      const title = el.getAttribute('title')
      if (!title) return
      savedTitle.current = title
      el.removeAttribute('title')
      target.current = el
      const rect = el.getBoundingClientRect()
      const x = Math.min(Math.max(rect.left + rect.width / 2, 70), window.innerWidth - 70)
      setTip({ text: title, x, y: rect.bottom + 9 })
    }

    const onOver = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[title]') as HTMLElement | null
      if (!el || el === target.current) return
      hide()
      timer.current = window.setTimeout(() => show(el), 220)
    }

    const onOut = (e: PointerEvent) => {
      const el = target.current
      if (el && e.relatedTarget && el.contains(e.relatedTarget as Node)) return
      hide()
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointerdown', hide)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointerdown', hide)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
      hide()
    }
  }, [])

  if (!tip) return null
  return (
    <div className="app-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.text}
    </div>
  )
}
