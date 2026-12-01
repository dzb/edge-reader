import { useState } from 'react'
import type { Bookmark, Highlight } from '../../types'
import { Icon } from '../Icon'
import { pct, relTime } from '../../lib/util'

interface Props {
  bookmarks: Bookmark[]
  highlights: Highlight[]
  onJump: (cfi: string) => void
  onDeleteBookmark: (id: string) => void
  onDeleteHighlight: (id: string) => void
  onClose: () => void
}

export default function NotesPanel({ bookmarks, highlights, onJump, onDeleteBookmark, onDeleteHighlight, onClose }: Props) {
  const [tab, setTab] = useState<'bookmarks' | 'highlights'>('bookmarks')

  return (
    <aside className="panel right notes-panel" onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>书签与高亮</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭">
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="tabs">
        <button className={tab === 'bookmarks' ? 'on' : ''} onClick={() => setTab('bookmarks')}>
          书签 <span>{bookmarks.length}</span>
        </button>
        <button className={tab === 'highlights' ? 'on' : ''} onClick={() => setTab('highlights')}>
          高亮 <span>{highlights.length}</span>
        </button>
      </div>

      <div className="panel-body">
        {tab === 'bookmarks' ? (
          bookmarks.length ? (
            <ul className="note-list">
              {bookmarks.map((b) => (
                <li key={b.id}>
                  <button className="note-main" onClick={() => onJump(b.cfi)}>
                    <span className="note-title">
                      <Icon name="bookmark" size={14} filled /> {b.chapter || '当前位置'}
                    </span>
                    <span className="note-sub">
                      {b.label} · {pct(b.percent)} · {relTime(b.createdAt)}
                    </span>
                  </button>
                  <button className="icon-btn tiny note-del" onClick={() => onDeleteBookmark(b.id)} aria-label="删除书签">
                    <Icon name="trash" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-empty">还没有书签。阅读时按 B 或点顶部书签按钮即可标记当前页。</p>
          )
        ) : highlights.length ? (
          <ul className="note-list">
            {highlights.map((h) => (
              <li key={h.id}>
                <button className="note-main" onClick={() => onJump(h.cfi)}>
                  <span className="note-title hl" style={{ borderColor: h.color }}>
                    <i style={{ background: h.color }} />
                    {h.text.slice(0, 90)}
                    {h.text.length > 90 ? '…' : ''}
                  </span>
                  <span className="note-sub">{relTime(h.createdAt)}</span>
                </button>
                <button className="icon-btn tiny note-del" onClick={() => onDeleteHighlight(h.id)} aria-label="删除高亮">
                  <Icon name="trash" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel-empty">选中正文里的文字，就能用荧光笔标记下来。</p>
        )}
      </div>
    </aside>
  )
}
