/**
 * Platform-aware shortcut labels. Keyboard handlers accept both Control and
 * Command, but the labels shown in the UI should follow the host convention.
 */
const nav = typeof navigator !== 'undefined' ? navigator : undefined

export const IS_MAC = !!nav && /mac|iphone|ipad|ipod/i.test(nav.platform || '')

/** The primary shortcut modifier on this platform. */
export const MODIFIER = IS_MAC ? '⌘' : 'Ctrl'

/**
 * Format a shortcut for display, e.g. `Ctrl+F` on Windows/Linux and `⌘F` on
 * macOS. Multi-key names such as `PageDown` keep their casing.
 */
export function shortcutLabel(key: string): string {
  const normalized = key.length === 1 ? key.toUpperCase() : key
  return IS_MAC ? `${MODIFIER}${normalized}` : `${MODIFIER}+${normalized}`
}
