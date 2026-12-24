import { useEffect, useMemo, useRef, useState } from 'react'
import type { Bookmark, TocEntry } from '../../types'
import { Icon } from '../Icon'
import { normalizeHref, pct, relTime } from '../../lib/util'

function baseName(href: string): string {
  const clean = normalizeHref(href).replace(/^\.\//, '')
  const parts = clean.split('/')
  return decodeURIComponent(parts[parts.length - 1] || clean).toLowerCase()
}

interface Props {
  toc: TocEntry[]
  bookmarks: Bookmark[]
  currentHref: string
  percent: number
  onJump: (href: string) => void
  onJumpBookmark: (cfi: string) => void
  onDeleteBookmark: (id: string) => void
  onClose: () => void
}

export default function TocPanel({
  toc,
  bookmarks,
  currentHref,
  percent,
  onJump,
  onJumpBookmark,
  onDeleteBookmark,
  onClose,
}: Props) {
  const [tab, setTab] = useState<'toc' | 'bookmarks'>('toc')
  const active = baseName(currentHref)
  const [filter, setFilter] = useState('')
  const activeRef = useRef<HTMLButtonElement>(null)
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? toc.filter((item) => item.label.toLowerCase().includes(q)) : toc
  }, [toc, filter])
  const activeIndex = useMemo(
    () => filtered.findIndex((item) => baseName(item.href) === active),
    [filtered, active],
  )
  const sortedBookmarks = useMemo(
    () => [...bookmarks].sort((a, b) => a.percent - b.percent || a.createdAt - b.createdAt),
    [bookmarks],
  )

  useEffect(() => {
    if (tab !== 'toc' || filter) return
    const frame = requestAnimationFrame(() => activeRef.current?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [tab, filter, currentHref, toc])

  return (
    <aside className="panel right toc-panel" onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>目录与书签</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭目录">
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="tabs">
        <button className={tab === 'toc' ? 'on' : ''} onClick={() => setTab('toc')}>
          目录 <span>{toc.length}</span>
        </button>
        <button className={tab === 'bookmarks' ? 'on' : ''} onClick={() => setTab('bookmarks')}>
          书签 <span>{bookmarks.length}</span>
        </button>
      </div>

      {tab === 'toc' ? (
        <>
          <div className="panel-progress">
            <span style={{ width: `${Math.max(2, percent * 100)}%` }} />
          </div>
          <div className="search-input toc-filter">
            <Icon name="search" size={16} />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="筛选章节"
              aria-label="筛选章节"
              spellCheck={false}
            />
            {filter && (
              <button className="icon-btn tiny" onClick={() => setFilter('')} aria-label="清空筛选">
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          <div className="panel-body">
            {toc.length === 0 ? (
              <p className="panel-empty">这本书没有提供目录。</p>
            ) : filtered.length === 0 ? (
              <p className="panel-empty">没有匹配的章节。</p>
            ) : (
              <ul className="toc-list">
                {filtered.map((item, index) => {
                  const isActive = index === activeIndex
                  return (
                    <li key={`${item.id}-${item.href}`} style={{ paddingLeft: 10 + item.depth * 14 }}>
                      <button
                        ref={isActive ? activeRef : undefined}
                        className={isActive ? 'active' : ''}
                        onClick={() => onJump(item.href)}
                        title={item.label}
                      >
                        {item.label}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <div className="panel-foot">
            <span>已读 {pct(percent)}</span>
            <span>{toc.length} 个章节</span>
          </div>
        </>
      ) : (
        <>
          <div className="panel-body">
            {sortedBookmarks.length ? (
              <ul className="note-list">
                {sortedBookmarks.map((bookmark) => (
                  <li key={bookmark.id}>
                    <button className="note-main" onClick={() => onJumpBookmark(bookmark.cfi)}>
                      <span className="note-title">
                        <Icon name="bookmark" size={14} filled /> {bookmark.chapter || '当前位置'}
                      </span>
                      <span className="note-sub">
                        {bookmark.label} · {pct(bookmark.percent)} · {relTime(bookmark.createdAt)}
                      </span>
                    </button>
                    <button
                      className="icon-btn tiny note-del"
                      onClick={() => onDeleteBookmark(bookmark.id)}
                      aria-label="删除书签"
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-empty">还没有书签。阅读时按 B 或点顶部书签按钮即可标记当前位置。</p>
            )}
          </div>
          <div className="panel-foot">
            <span>{bookmarks.length} 个书签</span>
            <span>按阅读顺序排列</span>
          </div>
        </>
      )}
    </aside>
  )
}
