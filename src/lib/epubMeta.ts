import ePub from 'epubjs'
import type { BookMeta } from '../types'
import { blobUrlToDataUrl, uid } from './util'

/**
 * Reads only the OPF metadata + cover out of an EPUB so the shelf can be built
 * without keeping a live book instance around.
 */
export async function readEpubMeta(data: ArrayBuffer, fileName: string): Promise<BookMeta> {
  const book: any = ePub(data)
  await book.ready
  const md = book.packaging?.metadata ?? {}

  let cover: string | undefined
  try {
    const url = await book.coverUrl()
    if (url) cover = await blobUrlToDataUrl(url)
  } catch {
    /* cover is optional */
  }

  const fallbackTitle = fileName.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim()
  const meta: BookMeta = {
    id: uid(),
    title: String(md.title || fallbackTitle || '未命名书籍').trim(),
    author: String(md.creator || '未知作者').trim() || '未知作者',
    cover,
    fileName,
    size: data.byteLength,
    addedAt: Date.now(),
    progress: 0,
    kind: 'epub',
  }

  try {
    book.destroy()
  } catch {
    /* ignore */
  }
  return meta
}
