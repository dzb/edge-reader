export const PAGE_TURN_MS = 520

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/**
 * Drive the live EPUB column scroll with one synchronized rAF clock. Using the
 * real scroll position (instead of transforming the oversized iframe) keeps
 * WKWebView's text layer rendered normally, so frames stay complete while the
 * page moves. The curve is deliberately unhurried near both ends, which reads
 * closer to Books than a short ease-out.
 */
export async function animatePageScroll(element: HTMLElement, distance: number): Promise<void> {
  const from = element.scrollLeft
  const target = from + distance
  const start = performance.now()
  let frame = 0

  await new Promise<void>((resolve) => {
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / PAGE_TURN_MS))
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
      element.scrollLeft = from + (target - from) * eased
      if (p < 1) {
        frame = requestAnimationFrame(tick)
      } else {
        element.scrollLeft = target
        resolve()
      }
    }
    frame = requestAnimationFrame(tick)
  })

  cancelAnimationFrame(frame)
}

/**
 * At chapter boundaries epub.js swaps the iframe, so a continuous scroll is
 * not available. The paper stays fixed and only the text fades through. This
 * avoids cloning the whole iframe and never exposes a moving paper seam.
 */
export async function fadePageContent(element: HTMLElement, swap: () => Promise<void>): Promise<void> {
  if (prefersReducedMotion()) {
    await swap()
    return
  }
  const previousWillChange = element.style.willChange
  element.style.willChange = 'opacity'
  const out = element.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 150,
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    fill: 'both',
  })
  try {
    await out.finished
    await swap()
    // Let the replacement iframe paint once while the old text is fully hidden.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    out.cancel()
    const back = element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 240,
      easing: 'cubic-bezier(0, 0, 0.2, 1)',
    })
    await back.finished
  } catch {
    /* Reader closed or animation aborted. */
  } finally {
    out.cancel()
    element.style.willChange = previousWillChange
  }
}
