export type ThemeName = 'light' | 'sepia' | 'dark'

export type BookKind = 'epub' | 'pdf' | 'txt'

export type FontSource = 'publisher' | 'publisher-font' | 'reader'

export interface ReaderSettings {
  theme: ThemeName
  fontSize: number
  lineHeight: number
  font: 'serif' | 'sans' | 'kai'
  measure: 'narrow' | 'medium' | 'wide'
  spread: 'auto' | 'single'
  indent: boolean
  justify: boolean
  /** How much of the book's own typography to respect. */
  fontSource: FontSource
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'light',
  fontSize: 19,
  lineHeight: 1.8,
  font: 'serif',
  measure: 'medium',
  spread: 'auto',
  indent: true,
  justify: true,
  fontSource: 'publisher-font',
}

export interface BookMeta {
  id: string
  title: string
  author: string
  cover?: string
  fileName: string
  size: number
  addedAt: number
  lastOpenedAt?: number
  progress?: number
  location?: string
  kind?: BookKind
  pageCount?: number
}

export interface Bookmark {
  id: string
  cfi: string
  label: string
  chapter: string
  percent: number
  createdAt: number
}

export interface Highlight {
  id: string
  cfi: string
  text: string
  color: string
  createdAt: number
  /** Optional reader note attached to this text-range highlight. */
  note?: string
  noteUpdatedAt?: number
}

export interface InkBox {
  x: number
  y: number
  w: number
  h: number
}

export interface InkStroke {
  id: string
  tool: 'pen' | 'marker'
  color: string
  width: number
  /** flat normalized points: [x0, y0, x1, y1, ...] in 0..1 of the page box */
  points: number[]
  /** Text CFI of the block the stroke belongs to; lets ink follow reflow. */
  anchor?: string
  /** The anchor block's box at draw time, normalized to the viewer area. */
  anchorBox?: InkBox
}

export interface PdfRect {
  x: number
  y: number
  w: number
  h: number
}

export interface PdfHighlight {
  id: string
  page: number
  rects: PdfRect[]
  color: string
  text: string
  createdAt: number
  /** Optional reader note attached to this text-range highlight. */
  note?: string
  noteUpdatedAt?: number
}

export interface PdfBookmark {
  id: string
  page: number
  label: string
  createdAt: number
}

export interface PdfState {
  page?: number
  scale?: number
  fit?: 'width' | 'page' | 'custom'
  spread?: 'single' | 'double'
  mode?: 'paged' | 'continuous'
  ink: Record<number, InkStroke[]>
  highlights: PdfHighlight[]
  bookmarks?: PdfBookmark[]
}

export interface BookState {
  location?: string
  progress?: number
  bookmarks: Bookmark[]
  highlights: Highlight[]
  ink: Record<string, InkStroke[]>
  settings: Partial<ReaderSettings>
  /** null/undefined means the book follows the global defaults. */
  settingsOverride?: Partial<ReaderSettings> | null
  pdf?: PdfState
}

export interface PdfDefaults {
  mode: 'paged' | 'continuous'
  spread: 'single' | 'double'
  fit: 'width' | 'page'
}

export interface GlobalSettings {
  version: 1
  epub: ReaderSettings
  pdf: PdfDefaults
}

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  version: 1,
  epub: DEFAULT_SETTINGS,
  pdf: { mode: 'paged', spread: 'double', fit: 'page' },
}

export const EMPTY_BOOK_STATE: BookState = {
  bookmarks: [],
  highlights: [],
  ink: {},
  settings: {},
}

export interface TocEntry {
  id: string
  href: string
  label: string
  depth: number
  subitems?: TocEntry[]
}

export interface LocatedChapter {
  chapter: string
  page: number
  total: number
  percent: number
  href: string
  cfi?: string
  atStart: boolean
  atEnd: boolean
}
