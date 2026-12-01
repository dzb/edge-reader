export function uid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function relTime(ts?: number): string {
  if (!ts) return '尚未阅读'
  const diff = Date.now() - ts
  const m = Math.floor(diff / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d} 天前`
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

export function pct(n?: number): string {
  if (!n || n <= 0) return '0%'
  if (n >= 0.9995) return '100%'
  return `${(n * 100).toFixed(1)}%`
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

export function debounce<T extends (...args: any[]) => void>(fn: T, wait: number) {
  let timer: number | undefined
  const wrapped = (...args: Parameters<T>) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => fn(...args), wait)
  }
  wrapped.flush = (...args: Parameters<T>) => {
    window.clearTimeout(timer)
    fn(...args)
  }
  wrapped.cancel = () => window.clearTimeout(timer)
  return wrapped as T & { flush: (...args: Parameters<T>) => void; cancel: () => void }
}

export function normalizeHref(href: string): string {
  return decodeURIComponent(href.split('#')[0])
}

export async function blobUrlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url)
  const blob = await res.blob()
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
