import { useCallback, useEffect, useRef, useState } from 'react'

export interface Sentence {
  text: string
  cfi: string
}

export interface ReadAloudApi {
  active: boolean
  paused: boolean
  rate: number
  voiceURI: string
  voices: SpeechSynthesisVoice[]
  currentText: string
  start: () => void
  stop: () => void
  pause: () => void
  resume: () => void
  setRate: (rate: number) => void
  setVoice: (uri: string) => void
  handleRelocated: () => void
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

function visibleBounds(rendition: any): { left: number; right: number; top: number; bottom: number } | null {
  const contents = rendition?.getContents?.()[0]
  const frame = contents?.document?.defaultView?.frameElement as HTMLElement | null
  const container = rendition?.manager?.container as HTMLElement | null
  if (!frame || !container) return null
  const c = container.getBoundingClientRect()
  const f = frame.getBoundingClientRect()
  return {
    left: Math.max(0, c.left - f.left),
    right: Math.min(f.width, c.right - f.left),
    top: Math.max(0, c.top - f.top),
    bottom: Math.min(f.height, c.bottom - f.top),
  }
}

function collectVisibleSentences(rendition: any): Sentence[] {
  const contents = rendition?.getContents?.()[0]
  const doc: Document | undefined = contents?.document
  const win: Window | undefined = contents?.window
  if (!doc || !win || !doc.body) return []
  const bounds = visibleBounds(rendition) ?? {
    left: 0,
    right: doc.documentElement.clientWidth || 1,
    top: 0,
    bottom: doc.documentElement.clientHeight || 1,
  }
  const out: Sentence[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node: Node) {
      const el = (node as Text).parentElement
      if (!el) return NodeFilter.FILTER_REJECT
      const tag = el.tagName
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TITLE') return NodeFilter.FILTER_REJECT
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })

  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const raw = node.nodeValue ?? ''
    const re = /[^。！？!?；;\n]+[。！？!?；;]?/g
    let m: RegExpExecArray | null
    while ((m = re.exec(raw))) {
      const piece = m[0]
      if (!piece.trim()) continue
      const range = doc.createRange()
      range.setStart(node, m.index)
      range.setEnd(node, m.index + piece.length)
      const rect = range.getBoundingClientRect()
      if (!rect.width && !rect.height) continue
      const visible =
        rect.right > bounds.left && rect.left < bounds.right && rect.bottom > bounds.top && rect.top < bounds.bottom
      if (!visible) continue
      let cfi = ''
      try {
        cfi = contents.cfiFromRange(range)
      } catch {
        continue
      }
      if (!cfi) continue
      out.push({ text: piece.trim(), cfi })
    }
  }
  return out
}

export function useReadAloud(
  getRendition: () => any,
  onAdvancePage: () => Promise<boolean>,
): ReadAloudApi {
  const [active, setActive] = useState(false)
  const [paused, setPaused] = useState(false)
  const [rate, setRateState] = useState(1)
  const [voiceURI, setVoiceState] = useState('')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [currentText, setCurrentText] = useState('')

  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null
  const queueRef = useRef<Sentence[]>([])
  const idxRef = useRef(0)
  const activeRef = useRef(false)
  const pausedRef = useRef(false)
  const rateRef = useRef(1)
  const voiceRef = useRef('')
  const voicesRef = useRef<SpeechSynthesisVoice[]>([])
  const tokenRef = useRef(0)
  const advancingRef = useRef(false)
  const lastCfiRef = useRef<string | null>(null)
  const onAdvanceRef = useRef(onAdvancePage)
  onAdvanceRef.current = onAdvancePage

  useEffect(() => {
    if (!synth) return
    const load = () => {
      const list = synth.getVoices()
      voicesRef.current = list
      setVoices(list)
      const score = (v: SpeechSynthesisVoice) => {
        const id = `${v.lang} ${v.name}`
        let s = 0
        if (/zh[-_]?CN|zh[-_]?Hans/i.test(v.lang)) s += 6
        else if (/^zh/i.test(v.lang)) s += 3
        if (/xiaoxiao|yunxi|yunyang|huihui|yaoyao|natural/i.test(v.name)) s += 3
        if (/cantonese|zh[-_]HK|zh[-_]TW|粵|國語|台湾/i.test(id)) s -= 5
        return s
      }
      const zh = list.filter((v) => /zh|chinese|中文|普通话/i.test(`${v.lang} ${v.name}`))
      if (zh.length) {
        const preferred = zh.reduce((best, v) => (score(v) > score(best) ? v : best), zh[0])
        if (!voiceRef.current) {
          voiceRef.current = preferred.voiceURI
          setVoiceState(preferred.voiceURI)
        }
      }
    }
    load()
    synth.onvoiceschanged = load
    return () => {
      if (synth) synth.onvoiceschanged = null
    }
  }, [synth])

  const clearHighlight = useCallback(() => {
    const r = getRendition()
    if (!r || !lastCfiRef.current) return
    try {
      r.annotations.remove(lastCfiRef.current, 'highlight')
    } catch {
      /* ignore */
    }
    lastCfiRef.current = null
  }, [getRendition])

  const highlight = useCallback(
    (cfi: string) => {
      const r = getRendition()
      if (!r) return
      clearHighlight()
      try {
        r.annotations.highlight(cfi, {}, undefined, 'tts-hl', {
          fill: '#0078d7',
          'fill-opacity': '0.22',
          'mix-blend-mode': 'multiply',
        })
        lastCfiRef.current = cfi
      } catch {
        /* ignore */
      }
    },
    [clearHighlight, getRendition],
  )

  const stop = useCallback(() => {
    activeRef.current = false
    pausedRef.current = false
    tokenRef.current += 1
    setActive(false)
    setPaused(false)
    setCurrentText('')
    try {
      synth?.cancel()
    } catch {
      /* ignore */
    }
    clearHighlight()
  }, [clearHighlight, synth])

  const speakAt = useCallback(
    (index: number) => {
      if (!activeRef.current || !synth) return
      const queue = queueRef.current
      if (index >= queue.length) {
        // page finished -> turn the page and continue
        advancingRef.current = true
        void (async () => {
          const ok = await onAdvanceRef.current()
          advancingRef.current = false
          if (!ok || !activeRef.current) {
            stop()
            return
          }
          await sleep(220)
          if (!activeRef.current) return
          queueRef.current = collectVisibleSentences(getRendition())
          idxRef.current = 0
          speakAt(0)
        })()
        return
      }
      const sentence = queue[index]
      idxRef.current = index
      setCurrentText(sentence.text)
      highlight(sentence.cfi)

      const token = ++tokenRef.current
      const utter = new SpeechSynthesisUtterance(sentence.text)
      utter.lang = /[\u4e00-\u9fff]/.test(sentence.text) ? 'zh-CN' : 'en-US'
      utter.rate = rateRef.current
      utter.pitch = 1
      const voice = voicesRef.current.find((v) => v.voiceURI === voiceRef.current)
      if (voice) utter.voice = voice
      utter.onend = () => {
        if (token !== tokenRef.current || !activeRef.current) return
        speakAt(index + 1)
      }
      utter.onerror = (ev: any) => {
        if (token !== tokenRef.current || !activeRef.current) return
        speakAt(index + 1)
      }
      try {
        // Do not cancel here: WebKit can drop an utterance that is queued in
        // the same tick as cancel(). Interruptions are cancelled by stop(),
        // setRate() and setVoice() before they call speakAt() again.
        synth.speak(utter)
      } catch {
        speakAt(index + 1)
      }
    },
    [getRendition, highlight, stop, synth],
  )

  const start = useCallback(() => {
    if (!synth) return
    activeRef.current = true
    pausedRef.current = false
    setActive(true)
    setPaused(false)
    queueRef.current = collectVisibleSentences(getRendition())
    idxRef.current = 0
    if (!queueRef.current.length) {
      stop()
      return
    }
    speakAt(0)
  }, [getRendition, speakAt, stop, synth])

  const pause = useCallback(() => {
    if (!activeRef.current) return
    pausedRef.current = true
    setPaused(true)
    synth?.pause()
  }, [synth])

  const resume = useCallback(() => {
    if (!activeRef.current) return
    pausedRef.current = false
    setPaused(false)
    if (!queueRef.current.length) {
      queueRef.current = collectVisibleSentences(getRendition())
      idxRef.current = 0
      if (queueRef.current.length) speakAt(0)
      return
    }
    synth?.resume()
  }, [getRendition, speakAt, synth])

  const setRate = useCallback(
    (next: number) => {
      rateRef.current = next
      setRateState(next)
      if (activeRef.current && !pausedRef.current) {
        tokenRef.current += 1
        synth?.cancel()
        speakAt(idxRef.current)
      }
    },
    [speakAt, synth],
  )

  const setVoice = useCallback(
    (uri: string) => {
      voiceRef.current = uri
      setVoiceState(uri)
      if (activeRef.current && !pausedRef.current) {
        tokenRef.current += 1
        synth?.cancel()
        speakAt(idxRef.current)
      }
    },
    [speakAt, synth],
  )

  const handleRelocated = useCallback(() => {
    if (!activeRef.current || advancingRef.current) return
    // The reader moved while listening: restart from the top of the new page.
    tokenRef.current += 1
    synth?.cancel()
    if (pausedRef.current) {
      queueRef.current = []
      idxRef.current = 0
      return
    }
    window.setTimeout(() => {
      if (!activeRef.current || pausedRef.current) return
      queueRef.current = collectVisibleSentences(getRendition())
      idxRef.current = 0
      if (!queueRef.current.length) return
      speakAt(0)
    }, 240)
  }, [getRendition, speakAt, synth])

  useEffect(
    () => () => {
      activeRef.current = false
      try {
        synth?.cancel()
      } catch {
        /* ignore */
      }
    },
    [synth],
  )

  return {
    active,
    paused,
    rate,
    voiceURI,
    voices,
    currentText,
    start,
    stop,
    pause,
    resume,
    setRate,
    setVoice,
    handleRelocated,
  }
}
