import JSZip from 'jszip'
import type { BookMeta } from '../types'
import { uid } from './util'

const MAX_TITLE_LENGTH = 90
const MAX_CHAPTER_CHARS = 24000
const FALLBACK_PART_CHARS = 9000
const CN_NUMBER = '0-9０-９零〇一二两三四五六七八九十百千万'

interface TxtChapter {
  title: string
  content: string
}

export interface TxtImport {
  meta: BookMeta
  data: ArrayBuffer
}

function decodeBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  if (!bytes.length) return ''

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }

  // BOM-less UTF-16 is common in older Chinese text dumps. Newlines and ASCII
  // punctuation leave a strong zero-byte pattern at one of the two byte slots.
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
  let evenZeros = 0
  let oddZeros = 0
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) {
      if (i % 2 === 0) evenZeros++
      else oddZeros++
    }
  }
  if (oddZeros > sample.length * 0.06 && evenZeros < oddZeros / 5) {
    return new TextDecoder('utf-16le').decode(bytes)
  }
  if (evenZeros > sample.length * 0.06 && oddZeros < evenZeros / 5) {
    return new TextDecoder('utf-16be').decode(bytes)
  }

  // Strict UTF-8 avoids silently accepting a GBK file with replacement chars.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    /* try legacy Chinese encodings below */
  }
  for (const encoding of ['gb18030', 'gbk', 'big5']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {
      /* encoding unavailable or file is not this encoding */
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

function cleanLine(line: string): string {
  return line.replace(/\u3000/g, ' ').replace(/[\t ]+/g, ' ').trim()
}

function cleanHeading(line: string): string {
  return cleanLine(line)
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[=*_~]{2,}\s*/, '')
    .replace(/\s*[=*_~]{2,}$/, '')
    .trim()
}

function looksLikeMetadata(title: string): boolean {
  if (/^(?:作者|著者|译者|编者|校对|制作|录入|整理|扫描|OCR|版权|声明|资料|简介|内容简介|目录)[：:\s]/i.test(title)) return true
  if (/作者\s*[：:]/i.test(title)) return true
  if (/(?:译|著|制作|校对|录入|整理|扫描|OCR)$/i.test(title)) return true
  if (/^《[^》]*(?:作品集|全集|文集|小说集|中短篇|科幻作品)[^》]*》$/i.test(title)) return true
  return false
}

function isShortTitleCandidate(lines: string[], index: number): string | null {
  const raw = lines[index]
  const title = cleanHeading(raw)
  if (title.length < 2 || title.length > 28) return null
  const previousBlank = index === 0 || !cleanLine(lines[index - 1])
  const nextBlank = index + 1 >= lines.length || !cleanLine(lines[index + 1])
  if (!previousBlank || !nextBlank) return null
  if (/[。！？!?；;，,]/.test(title)) return null
  if (/[“”"「」『』‘’\[\]〔〕（）()【】]/.test(title)) return null
  if (/[：:]/.test(title)) return null
  if (/^[—…·\-]/.test(title)) return null
  if (/(?:…+|\.{3,}|—{1,}|-{2,})$/.test(title)) return null
  if (/^[0-9０-９零〇一二两三四五六七八九十百千万]+(?:[、.．])?$/.test(title)) return null
  if (/^[〔（(【\[]?[0-9０-９零〇一二两三四五六七八九十百千万]+[〕）)】\]]?$/.test(title)) return null
  if (looksLikeMetadata(title)) return null
  if (/^[*#>]/.test(title)) return null

  // A lead-in ending with a colon is describing the following text, not giving
  // it a chapter title.
  let prev = index - 1
  while (prev >= 0 && !cleanLine(lines[prev])) prev--
  if (prev >= 0 && /[：:]$/.test(cleanLine(lines[prev]))) return null

  // The following paragraph should have some substance. Look a few non-empty
  // lines ahead so a story title followed by a short section marker still works.
  let next = index + 1
  let looked = 0
  let substantialNext = false
  while (next < lines.length && looked < 4) {
    const value = cleanLine(lines[next])
    if (value) {
      looked++
      if (value.length >= 12) {
        substantialNext = true
        break
      }
    }
    next++
  }
  if (!substantialNext) return null
  return title
}

function detectHeading(lines: string[], index: number): string | null {
  const raw = cleanHeading(lines[index])
  if (!raw || raw.length > MAX_TITLE_LENGTH) return null

  const compact = raw.replace(/\s+/g, '')
  const chapter = compact.match(new RegExp(`^第([${CN_NUMBER}]+)([章节回卷篇部集幕])(.*)$`))
  if (chapter) {
    const rest = chapter[3]
    if (!rest || /^[：:、.．·—\-]/.test(rest) || (rest.length <= 24 && !/[。！？!?；;，,]/.test(rest))) {
      return raw
    }
  }

  const volume = compact.match(new RegExp(`^(卷|部|篇)([${CN_NUMBER}]+)(.*)$`))
  if (volume) {
    const rest = volume[3]
    if (!rest || /^[：:、.．·—\-]/.test(rest) || (rest.length <= 24 && !/[。！？!?；;，,]/.test(rest))) {
      return raw
    }
  }

  const special = compact.match(/^(序章|楔子|引子|前言|序言|序|后记|尾声|终章|番外(?:篇)?)(.*)$/)
  if (special) {
    const rest = special[2]
    if (!rest || /^[：:、.．·—\-]/.test(rest) || (rest.length <= 24 && !/[。！？!?；;，,]/.test(rest))) {
      return raw
    }
  }

  if (/^(?:chapter|part|volume|book|prologue|epilogue)\b/i.test(raw)) return raw

  return isShortTitleCandidate(lines, index)
}

function splitBlocks(content: string): string[][] {
  const lines = content.replace(/\r\n?/g, '\n').replace(/\r/g, '\n').split('\n')
  const blocks: string[][] = []
  let current: string[] = []
  for (const line of lines) {
    if (!line.trim()) {
      if (current.length) {
        blocks.push(current)
        current = []
      }
    } else {
      current.push(line)
    }
  }
  if (current.length) blocks.push(current)
  return blocks
}

function joinWrappedLines(lines: string[]): string {
  let result = ''
  for (const raw of lines) {
    const line = cleanLine(raw)
    if (!line) continue
    if (!result) {
      result = line
    } else if (/[A-Za-z0-9]$/.test(result) && /^[A-Za-z0-9]/.test(line)) {
      result += ' ' + line
    } else {
      result += line
    }
  }
  return result
}

function paragraphsOf(content: string): string[] {
  const blocks = splitBlocks(content)
  if (!blocks.length) return []
  const hasParagraphBreaks = blocks.length > 1
  const result: string[] = []
  for (const block of blocks) {
    if (!block.length) continue
    if (!hasParagraphBreaks) {
      // No blank lines: most TXT files use one paragraph per line. This also
      // avoids merging a whole chapter into one enormous paragraph.
      for (const line of block) {
        const text = cleanLine(line)
        if (text) result.push(text)
      }
    } else {
      const text = joinWrappedLines(block)
      if (text) result.push(text)
    }
  }
  return result
}

function chunkByParagraphs(title: string, content: string, limit: number): TxtChapter[] {
  const blocks = splitBlocks(content)
  if (!blocks.length) return [{ title, content }]
  const chunks: TxtChapter[] = []
  let current: string[] = []
  let size = 0
  const flush = () => {
    if (!current.length) return
    chunks.push({ title, content: current.join('\n\n') })
    current = []
    size = 0
  }
  for (const block of blocks) {
    const text = block.join('\n')
    if (size && size + text.length > limit) flush()
    current.push(text)
    size += text.length
  }
  flush()
  return chunks.length ? chunks : [{ title, content }]
}

function splitLongChapters(chapters: TxtChapter[]): TxtChapter[] {
  const out: TxtChapter[] = []
  for (const chapter of chapters) {
    if (chapter.content.length <= MAX_CHAPTER_CHARS) {
      out.push(chapter)
      continue
    }
    const parts = chunkByParagraphs(chapter.title, chapter.content, MAX_CHAPTER_CHARS)
    parts.forEach((part, i) => {
      out.push({
        title: parts.length > 1 ? `${chapter.title}（${i + 1}）` : chapter.title,
        content: part.content,
      })
    })
  }
  return out
}

function fallbackChapters(text: string): TxtChapter[] {
  const blocks = splitBlocks(text)
  if (!blocks.length) return [{ title: '正文', content: text }]
  const chapters: TxtChapter[] = []
  let current: string[] = []
  let size = 0
  let index = 1
  const flush = () => {
    if (!current.length) return
    chapters.push({ title: `第 ${index} 节`, content: current.join('\n\n') })
    index++
    current = []
    size = 0
  }
  for (const block of blocks) {
    const value = block.join('\n')
    if (size && size + value.length > FALLBACK_PART_CHARS) flush()
    current.push(value)
    size += value.length
  }
  flush()
  if (chapters.length === 1) chapters[0].title = '正文'
  return chapters
}

function extractChapters(text: string): TxtChapter[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\r/g, '\n').split('\n')
  const chapters: TxtChapter[] = []
  let title = '前言'
  let current: string[] = []
  let sawHeading = false
  const seenTitles = new Map<string, TxtChapter>()

  const push = () => {
    const content = current.join('\n').trim()
    if (!content) return
    const normalized = title.replace(/\s+/g, '')
    const existing = seenTitles.get(normalized)
    if (existing) {
      // A repeated heading at the end of many TXT files is usually a table of
      // contents/colophon block. Only merge substantive duplicate sections.
      if (content.length > 800) existing.content += '\n\n' + content
      return
    }
    const chapter = { title, content }
    seenTitles.set(normalized, chapter)
    chapters.push(chapter)
  }

  for (let i = 0; i < lines.length; i++) {
    const heading = detectHeading(lines, i)
    if (heading) {
      push()
      title = heading
      current = []
      sawHeading = true
      continue
    }
    current.push(lines[i])
  }
  push()

  if (!sawHeading) return splitLongChapters(fallbackChapters(text))
  if (chapters.length <= 1) {
    const fallback = fallbackChapters(text)
    if (fallback.length > 1) return fallback
  }
  return splitLongChapters(chapters)
}

function extractMeta(text: string, fileName: string): { title: string; author: string } {
  const fallback = fileName
    .replace(/\.txt$/i, '')
    .replace(/作者[：:].*$/i, '')
    .replace(/^《|》$/g, '')
    .replace(/_+/g, ' ')
    .trim()
  const head = text.slice(0, 64 * 1024).split(/\r?\n/).slice(0, 120).join('\n')
  const titleMatch = head.match(/(?:书名|作品名|标题)\s*[：:]\s*([^\r\n]{1,80})/i)
  const authorMatch =
    head.match(/(?:作者|著者)\s*[：:]\s*([^\r\n]{1,80})/i) ??
    fileName.match(/作者\s*[：:]\s*([^.\r\n]{1,80})/i)
  const inferredAuthor = fallback.match(
    /^([\u4e00-\u9fff·]{2,12})(?=中短篇|短篇|科幻|作品集|全集|文集|小说集|选集|合集)/,
  )?.[1]
  const genericPrefix = /^(?:世界|中国|外国|经典|当代|现代|科幻|推理|悬疑|武侠|言情|网络|短篇|中篇)/.test(
    inferredAuthor ?? '',
  )
  return {
    title: (titleMatch?.[1] ?? fallback ?? '未命名文本').trim() || '未命名文本',
    author: (authorMatch?.[1] ?? (!genericPrefix ? inferredAuthor : undefined) ?? '未知作者').trim() || '未知作者',
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function chapterXhtml(title: string, content: string): string {
  const paragraphs = paragraphsOf(content)
    .map((paragraph) => `<p>${escapeXml(paragraph)}</p>`)
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">
<head><title>${escapeXml(title)}</title></head>
<body>
<h1>${escapeXml(title)}</h1>
${paragraphs || '<p></p>'}
</body>
</html>`
}

export async function readTxtBook(
  data: ArrayBuffer,
  fileName: string,
  onProgress?: (percent: number, label: string) => void,
): Promise<TxtImport> {
  onProgress?.(0.02, '解码文本…')
  const text = decodeBytes(data).replace(/^\uFEFF/, '')
  if (!text.trim()) throw new Error('文件是空的')
  onProgress?.(0.22, '识别章节…')
  const { title, author } = extractMeta(text, fileName)
  const chapters = extractChapters(text)
  onProgress?.(0.42, '打包 EPUB…')
  const id = uid()
  const zip = new JSZip()
  const bookTitle = escapeXml(title)
  const bookAuthor = escapeXml(author)

  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
  )

  const navItems: string[] = []
  const manifest: string[] = []
  const spine: string[] = []
  chapters.forEach((chapter, index) => {
    const href = `chapter-${String(index + 1).padStart(4, '0')}.xhtml`
    zip.file(`OEBPS/${href}`, chapterXhtml(chapter.title, chapter.content))
    manifest.push(`<item id="chapter-${index + 1}" href="${href}" media-type="application/xhtml+xml"/>`)
    spine.push(`<itemref idref="chapter-${index + 1}"/>`)
    navItems.push(`<li><a href="${href}">${escapeXml(chapter.title)}</a></li>`)
  })

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN">
<head><title>目录</title></head>
<body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>${navItems.join('')}</ol></nav></body>
</html>`,
  )
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:${id}</dc:identifier>
    <dc:title>${bookTitle}</dc:title>
    <dc:creator>${bookAuthor}</dc:creator>
    <dc:language>zh-CN</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    ${manifest.join('\n    ')}
  </manifest>
  <spine>${spine.join('')}</spine>
</package>`,
  )

  const epub = await zip.generateAsync(
    {
      type: 'arraybuffer',
      mimeType: 'application/epub+zip',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (metadata) => onProgress?.(0.42 + (metadata.percent / 100) * 0.56, '打包 EPUB…'),
  )
  onProgress?.(1, '完成')

  return {
    meta: {
      id,
      title,
      author,
      fileName,
      size: data.byteLength,
      addedAt: Date.now(),
      progress: 0,
      kind: 'txt',
    },
    data: epub,
  }
}
