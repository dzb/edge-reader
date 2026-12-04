/** Shared annotation palette. Pen strokes stay opaque; highlighters stay transparent. */
export const PEN_COLORS = ['#252528', '#f0445a', '#0b84f3', '#0ea86f', '#f5a700']

/**
 * Scheme C colours (violet omitted), used only as a light background wash.
 * The alpha is applied separately by the EPUB annotation layer, PDF highlight
 * group and freehand marker renderer.
 */
export const HIGHLIGHT_COLORS = ['#ffd43b', '#69db7c', '#74c0fc', '#ff8fab']

export const SELECTION_COLOR = 'rgba(116, 192, 252, 0.20)'

const HIGHLIGHT_ALIASES: Record<string, string> = {
  // Older gold/sage/mist-blue/coral palettes, including the short-lived light wash.
  '#f6c344': '#ffd43b',
  '#ffd43b': '#ffd43b',
  '#ffe066': '#ffd43b',
  '#fff0a8': '#ffd43b',
  '#8fd694': '#69db7c',
  '#69db7c': '#69db7c',
  '#7be3a9': '#69db7c',
  '#c8f7d6': '#69db7c',
  '#8ec5ff': '#74c0fc',
  '#74c0fc': '#74c0fc',
  '#7cc8ff': '#74c0fc',
  '#c7e8ff': '#74c0fc',
  '#ff9db1': '#ff8fab',
  '#ff8fab': '#ff8fab',
  '#ff9cc0': '#ff8fab',
  '#ffd3e2': '#ff8fab',
  '#b197fc': '#74c0fc',
  '#c7b3ff': '#74c0fc',
}

/** Upgrade stored highlights from older palettes without losing note data. */
export function modernizeHighlightColor(color: string): string {
  return HIGHLIGHT_ALIASES[color.toLowerCase()] ?? color
}
