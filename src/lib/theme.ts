import type { ReaderSettings, ThemeName } from '../types'

export interface Palette {
  key: ThemeName
  label: string
  page: string
  desk: string
  text: string
  muted: string
  line: string
  accent: string
  bar: string
  ink: string
}

export const PALETTES: Record<ThemeName, Palette> = {
  light: {
    key: 'light',
    label: '浅色',
    page: '#ffffff',
    desk: '#ececee',
    text: '#1b1b1b',
    muted: '#707076',
    line: '#e3e3e6',
    accent: '#0078d7',
    bar: 'rgba(255,255,255,0.88)',
    ink: '#1b1b1b',
  },
  sepia: {
    key: 'sepia',
    label: '护眼',
    page: '#f8efdb',
    desk: '#e7dcc6',
    text: '#5a4632',
    muted: '#8d7a60',
    line: '#e2d5bb',
    accent: '#a8601d',
    bar: 'rgba(248,239,219,0.9)',
    ink: '#5a4632',
  },
  dark: {
    key: 'dark',
    label: '深色',
    page: '#1c1c1e',
    desk: '#0e0e10',
    text: '#cfcfd4',
    muted: '#8a8a91',
    line: '#2e2e33',
    accent: '#4cc2ff',
    bar: 'rgba(28,28,30,0.9)',
    ink: '#cfcfd4',
  },
}

export const FONT_STACKS: Record<ReaderSettings['font'], string> = {
  serif: '"Songti SC", "SimSun", "Source Han Serif SC", "Noto Serif CJK SC", Georgia, "Times New Roman", serif',
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif',
  kai: '"KaiTi", "STKaiti", "Kaiti SC", "BiauKai", serif',
}

export const MEASURES: Record<ReaderSettings['measure'], number> = {
  narrow: 800,
  medium: 1080,
  wide: 1240,
}

export function contentCss(s: ReaderSettings, p: Palette): string {
  const mode = s.fontSource ?? 'publisher-font'
  const publisher = mode === 'publisher'
  const customFont = mode === 'reader'
  const align = s.justify ? 'justify' : 'start'
  const indent = s.indent ? '2em' : '0'

  const typography = publisher
    ? ''
    : `
    font-size: ${s.fontSize}px !important;
    line-height: ${s.lineHeight} !important;
    text-align: ${align};
    text-justify: inter-ideograph;
    letter-spacing: 0.012em;`
  const family = customFont ? `font-family: ${FONT_STACKS[s.font]} !important;` : ''
  const blockSize = publisher
    ? ''
    : `p, div, li, dd, dt, blockquote, td, th, figcaption { font-size: 1em !important; }`
  const paragraphs = publisher
    ? ''
    : `
  p {
    margin: 0 0 0.42em 0 !important;
    text-indent: ${indent} !important;
    orphans: 2;
    widows: 2;
  }
  p + p { margin-top: 0 !important; }`
  const headings = publisher
    ? ''
    : `
  h1, h2, h3, h4, h5, h6 {
    text-indent: 0 !important;
    font-weight: 600 !important;
    line-height: 1.42 !important;
    text-align: left !important;
    margin: 1.15em 0 0.62em !important;
    break-after: avoid-column;
    page-break-after: avoid;
  }
  h1 + p, h2 + p, h3 + p, h4 + p { text-indent: ${indent} !important; }`
  const lists = publisher
    ? ''
    : `
  li, td, th, figcaption, caption { text-indent: 0 !important; text-align: ${align}; }
  ul, ol { margin: 0.55em 0 !important; padding-left: 1.5em !important; }
  li { margin: 0.18em 0 !important; }`
  const quoteIndent = publisher ? '' : 'text-indent: 0 !important;'

  return `
  html { background: ${p.page} !important; }
  body {
    background: ${p.page} !important;
    color: ${p.text} !important;
    ${family}
    -webkit-font-smoothing: antialiased;
    -webkit-text-size-adjust: 100%;
    text-rendering: optimizeLegibility;
    padding: 0 !important;
    margin: 0 !important;
    overflow-wrap: break-word;
    ${publisher ? '' : 'line-break: strict;'}
    ${typography}
  }
  ${blockSize}
  ${paragraphs}
  ${headings}
  ${lists}
  blockquote {
    margin: 0.8em 0 !important;
    padding-left: 1em;
    border-left: 2px solid ${p.line};
    color: ${p.muted} !important;
    ${quoteIndent}
  }
  img, svg, video, image {
    max-width: 100% !important;
    height: auto !important;
    display: block;
    margin: 0.75em auto !important;
    break-inside: avoid-column;
  }
  figure { margin: 0.8em 0 !important; break-inside: avoid-column; }
  table { width: 100%; border-collapse: collapse; font-size: 0.92em; }
  th, td { padding: 0.3em 0.45em; border: 1px solid ${p.line}; }
  pre { white-space: pre-wrap; word-break: break-word; font-size: 0.88em; line-height: 1.55; }
  code { font-size: 0.9em; }
  hr { border: 0; border-top: 1px solid ${p.line}; margin: 1.2em 0; }
  a { color: ${p.accent} !important; text-decoration: none; }
  sup, sub { line-height: 0; font-size: 0.75em; }
  ::selection { background: rgba(116, 192, 252, 0.20); }
  * { -webkit-hyphens: none !important; hyphens: none !important; }
  `
}

export function installContentStyles(contents: any, s: ReaderSettings, p: Palette): void {
  const doc: Document | undefined = contents?.document
  if (!doc || !doc.head) return
  let style = doc.getElementById('edge-reader-style') as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = 'edge-reader-style'
    doc.head.appendChild(style)
  }
  const css = contentCss(s, p)
  if (style.textContent !== css) style.textContent = css
}

export function paletteVars(p: Palette): Record<string, string> {
  return {
    '--page': p.page,
    '--desk': p.desk,
    '--text': p.text,
    '--muted': p.muted,
    '--line': p.line,
    '--accent': p.accent,
    '--bar': p.bar,
    '--ink': p.ink,
  }
}
