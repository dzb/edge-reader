import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { BookMeta } from '../types'
import { uid } from './util'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export const pdfjs = pdfjsLib

export type PDFDocument = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>
export type PDFTask = ReturnType<typeof pdfjsLib.getDocument>

export async function openPdf(data: ArrayBuffer): Promise<{ doc: PDFDocument; task: PDFTask }> {
  const task = pdfjsLib.getDocument({
    // pdf.js transfers (and detaches) the buffer it is given, so hand it a copy
    // to keep the original around for IndexedDB.
    data: new Uint8Array(data.slice(0)),
    useSystemFonts: true,
  })
  const doc = await task.promise
  return { doc, task }
}

export async function readPdfMeta(data: ArrayBuffer, fileName: string): Promise<BookMeta> {
  const { doc, task } = await openPdf(data)
  try {
    const numPages = doc.numPages
    let title = ''
    let author = ''
    try {
      const meta = await doc.getMetadata()
      const info = (meta?.info ?? {}) as Record<string, unknown>
      if (typeof info.Title === 'string') title = info.Title.trim()
      if (typeof info.Author === 'string') author = info.Author.trim()
    } catch {
      /* metadata is optional */
    }

    let cover: string | undefined
    try {
      const page = await doc.getPage(1)
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(2, 460 / base.width)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')
      if (ctx) {
        await page.render({ canvasContext: ctx, canvas, viewport }).promise
        cover = canvas.toDataURL('image/jpeg', 0.82)
      }
    } catch {
      /* cover is optional */
    }

    const fallback = fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim()
    const genericTitle = !title || /\.(?:html?|pdf)$/i.test(title) || /^(?:untitled|无标题)$/i.test(title)
    return {
      id: uid(),
      title: genericTitle ? fallback || '未命名 PDF' : title,
      author: author || 'PDF 文档',
      cover,
      fileName,
      size: data.byteLength,
      addedAt: Date.now(),
      progress: 0,
      kind: 'pdf',
      pageCount: numPages,
    }
  } finally {
    try {
      await task.destroy()
    } catch {
      /* ignore */
    }
  }
}

export async function pageText(doc: PDFDocument, pageNumber: number): Promise<string> {
  const page = await doc.getPage(pageNumber)
  const content = await page.getTextContent()
  return content.items
    .map((item: any) => (typeof item.str === 'string' ? item.str + (item.hasEOL ? ' ' : '') : ''))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    // Some embedded CJK fonts map glyphs to Kangxi radicals; NFKC turns them
    // back into normal ideographs so search and TTS work.
    .normalize('NFKC')
}
