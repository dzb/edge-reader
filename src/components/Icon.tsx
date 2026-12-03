import type { CSSProperties, ReactNode } from 'react'

export type IconName =
  | 'back'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-down'
  | 'bookmark'
  | 'toc'
  | 'search'
  | 'read'
  | 'pen'
  | 'type'
  | 'fullscreen'
  | 'close'
  | 'plus'
  | 'trash'
  | 'more'
  | 'check'
  | 'eraser'
  | 'marker'
  | 'undo'
  | 'play'
  | 'pause'
  | 'book'
  | 'upload'
  | 'layout'
  | 'note'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit-width'
  | 'fit-page'
  | 'rotate'
  | 'view-single'
  | 'view-double'
  | 'view-continuous'

const paths: Record<IconName, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  'chevron-left': <path d="M15 5l-7 7 7 7" />,
  'chevron-right': <path d="M9 5l7 7-7 7" />,
  'chevron-down': <path d="M5 9l7 7 7-7" />,
  bookmark: <path d="M7.5 4.5h9a1 1 0 011 1v14.2l-5.5-3.7-5.5 3.7V5.5a1 1 0 011-1z" />,
  toc: (
    <>
      <path d="M9.5 7h10M9.5 12h10M9.5 17h10" />
      <path d="M4.8 7h.01M4.8 12h.01M4.8 17h.01" strokeWidth="2.4" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="M15.4 15.4L20 20" />
    </>
  ),
  read: (
    <>
      <path d="M4 9.2h3.2L11.5 6v12L7.2 14.8H4z" />
      <path d="M15.2 8.6a4.6 4.6 0 010 6.8" />
      <path d="M17.8 6a8.3 8.3 0 010 12" />
    </>
  ),
  pen: (
    <>
      <path d="M4 20l4.2-1 9.6-9.6a2.3 2.3 0 00-3.2-3.2L5 15.8 4 20z" />
      <path d="M13.8 7.6l2.6 2.6" />
    </>
  ),
  type: (
    <>
      <text x="2.5" y="18" fontSize="13.5" fontWeight="600" fill="currentColor" stroke="none" fontFamily="-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif">
        A
      </text>
      <text x="12" y="18" fontSize="11" fontWeight="600" fill="currentColor" stroke="none" fontFamily="-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif">
        a
      </text>
    </>
  ),
  fullscreen: (
    <>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.5a1 1 0 011-1h3a1 1 0 011 1V7" />
      <path d="M6.8 7l.8 12a1 1 0 001 1h6.8a1 1 0 001-1l.8-12" />
    </>
  ),
  more: (
    <>
      <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.6" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  eraser: (
    <>
      <path d="M8.4 19.5H20" />
      <path d="M13.2 6.6l4.6 4.6-6.3 6.3H7.6l-2.3-2.3a1.2 1.2 0 010-1.7l7.9-6.9z" />
    </>
  ),
  marker: (
    <>
      <path d="M5.5 18.5l3.2-.7 8-8a2 2 0 00-2.8-2.8l-8 8-.4 3.5z" />
      <path d="M4 20.5h8" />
    </>
  ),
  undo: <path d="M8 8H4V4M4.5 8.5a8 8 0 111.6 9" />,
  play: <path d="M8 5.5l10 6.5-10 6.5z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <path d="M8 5.5v13M16 5.5v13" strokeWidth="2.6" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.2A2.2 2.2 0 016.2 3H19v15.5H6.2A2.2 2.2 0 004 20.7z" />
      <path d="M4 5.2v15.5" />
      <path d="M8 7.5h7" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4.5M7.5 9L12 4.5 16.5 9" />
      <path d="M5 15.5v3A1.5 1.5 0 006.5 20h11a1.5 1.5 0 001.5-1.5v-3" />
    </>
  ),
  layout: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.5" />
      <path d="M12 5v14" />
    </>
  ),
  note: (
    <>
      <path d="M6 4.5h9.5L20 9v10.5H6z" />
      <path d="M15 4.5V9h4.5" />
      <path d="M9 12.5h7M9 16h4.5" />
    </>
  ),
  'zoom-in': (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="M15.4 15.4L20 20" />
      <path d="M10.8 8.2v5.2M8.2 10.8h5.2" />
    </>
  ),
  'zoom-out': (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="M15.4 15.4L20 20" />
      <path d="M8.2 10.8h5.2" />
    </>
  ),
  'fit-width': (
    <>
      <path d="M4 8v8M20 8v8" />
      <path d="M7 12h10M7 12l2.6-2.6M7 12l2.6 2.6M17 12l-2.6-2.6M17 12l-2.6 2.6" />
    </>
  ),
  'fit-page': (
    <>
      <rect x="6" y="3.5" width="12" height="17" rx="1.5" />
      <path d="M12 8v8M12 8l-2 2M12 8l2 2M12 16l-2-2M12 16l2-2" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v4h-4" />
    </>
  ),
  'view-single': <rect x="6.5" y="4" width="11" height="16" rx="1.4" />,
  'view-double': (
    <>
      <rect x="2.8" y="4.5" width="8" height="15" rx="1.2" />
      <rect x="13.2" y="4.5" width="8" height="15" rx="1.2" />
    </>
  ),
  'view-continuous': (
    <>
      <rect x="6" y="2.8" width="12" height="5" rx="1.1" />
      <rect x="6" y="9.5" width="12" height="5" rx="1.1" />
      <rect x="6" y="16.2" width="12" height="5" rx="1.1" />
    </>
  ),
}

export function Icon({
  name,
  size = 20,
  filled = false,
  style,
  className,
}: {
  name: IconName
  size?: number
  filled?: boolean
  style?: CSSProperties
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  )
}
