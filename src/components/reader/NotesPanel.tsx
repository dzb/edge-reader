import { useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { relTime } from '../../lib/util'
import NoteEditor from './NoteEditor'

export interface NoteListItem {
  id: string
  quote: string
  color: string
  note?: string
  meta: string
  createdAt: number
  updatedAt?: number
}

export interface NoteBookmarkItem {
  id: string
  title: string
  meta: string
}

type NoteTab = 'bookmarks' | 'highlights' | 'notes'

interface Props {
  bookmarks?: NoteBookmarkItem[]
  items: NoteListItem[]
  colors: string[]
  editingId: string | null
  initialTab?: NoteTab
  emptyHint: string
  onJump: (id: string) => void
  onEdit: (id: string | null) => void
  onSave: (id: string, note: string, color: string) => void
  onDelete: (id: string) => void
  onDeleteBookmark?: (id: string) => void
  onClose: () => void
  className?: string
}

function hasNote(item: NoteListItem): boolean {
  return !!item.note?.trim()
}

function excerpt(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length)}…` : value
}

export default function NotesPanel({
  bookmarks,
  items,
  colors,
  editingId,
  initialTab,
  emptyHint,
  onJump,
  onEdit,
  onSave,
  onDelete,
  onDeleteBookmark,
  onClose,
  className = '',
}: Props) {
  const hasBookmarks = !!bookmarks
  const defaultTab: NoteTab =
    initialTab && (initialTab !== 'bookmarks' || hasBookmarks)
      ? initialTab
      : items.some(hasNote)
        ? 'notes'
        : 'highlights'
  const [tab, setTab] = useState<NoteTab>(defaultTab)
  const notes = useMemo(() => items.filter(hasNote), [items])
  const editing = editingId ? items.find((item) => item.id === editingId) : undefined

  const tabs: { key: NoteTab; label: string; count: number }[] = [
    ...(hasBookmarks ? [{ key: 'bookmarks' as const, label: '书签', count: bookmarks.length }] : []),
    { key: 'highlights', label: '高亮', count: items.length },
    { key: 'notes', label: '笔记', count: notes.length },
  ]

  function changeTab(next: NoteTab) {
    onEdit(null)
    setTab(next)
  }

  return (
    <aside className={`panel right notes-panel ${className}`} onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>阅读笔记</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭">
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="tabs">
        {tabs.map((entry) => (
          <button key={entry.key} className={tab === entry.key && !editing ? 'on' : ''} onClick={() => changeTab(entry.key)}>
            {entry.label} <span>{entry.count}</span>
          </button>
        ))}
      </div>

      <div className="panel-body">
        {editing ? (
          <NoteEditor
            key={editing.id}
            quote={editing.quote}
            color={editing.color}
            note={editing.note ?? ''}
            colors={colors}
            hasNote={hasNote(editing)}
            onSave={(note, color) => {
              onSave(editing.id, note, color)
              onEdit(null)
            }}
            onDelete={() => onDelete(editing.id)}
            onCancel={() => onEdit(null)}
          />
        ) : tab === 'bookmarks' ? (
          bookmarks?.length ? (
            <ul className="note-list">
              {bookmarks.map((bookmark) => (
                <li key={bookmark.id}>
                  <button className="note-main" onClick={() => onJump(bookmark.id)}>
                    <span className="note-title">
                      <Icon name="bookmark" size={14} filled /> {bookmark.title}
                    </span>
                    <span className="note-sub">{bookmark.meta}</span>
                  </button>
                  {onDeleteBookmark && (
                    <button className="icon-btn tiny note-del" onClick={() => onDeleteBookmark(bookmark.id)} aria-label="删除书签">
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-empty">还没有书签。阅读时按 B 或点顶部书签按钮即可标记当前页。</p>
          )
        ) : tab === 'notes' ? (
          notes.length ? (
            <ul className="note-list">
              {notes.map((item) => (
                <li key={item.id}>
                  <button className="note-main" onClick={() => onEdit(item.id)}>
                    <span className="note-title hl" style={{ borderColor: item.color }}>
                      <i style={{ background: item.color }} />
                      {excerpt(item.quote, 110)}
                    </span>
                    <span className="note-preview">{excerpt(item.note ?? '', 100)}</span>
                    <span className="note-sub">
                      {item.meta} · {relTime(item.updatedAt ?? item.createdAt)}
                    </span>
                  </button>
                  <div className="note-row-actions">
                    <button className="icon-btn tiny" onClick={() => onJump(item.id)} aria-label="跳到原文" title="跳到原文">
                      <Icon name="book" size={14} />
                    </button>
                    <button className="icon-btn tiny" onClick={() => onDelete(item.id)} aria-label="删除笔记" title="删除笔记">
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-empty">选中文字并高亮后，点击高亮末尾的笔记图标，就可以写下自己的理解与感悟。</p>
          )
        ) : items.length ? (
          <ul className="note-list">
            {items.map((item) => (
              <li key={item.id}>
                <button className="note-main" onClick={() => onJump(item.id)}>
                  <span className="note-title hl" style={{ borderColor: item.color }}>
                    <i style={{ background: item.color }} />
                    {excerpt(item.quote, 90)}
                  </span>
                  {hasNote(item) && <span className="note-preview">{excerpt(item.note ?? '', 80)}</span>}
                  <span className="note-sub">
                    {item.meta}
                    {hasNote(item) ? ' · 有笔记' : ' · 未写笔记'}
                  </span>
                </button>
                <div className="note-row-actions">
                  <button
                    className="icon-btn tiny"
                    onClick={() => onEdit(item.id)}
                    aria-label={hasNote(item) ? '编辑笔记' : '写笔记'}
                    title={hasNote(item) ? '编辑笔记' : '写笔记'}
                  >
                    <Icon name="note" size={14} />
                  </button>
                  <button className="icon-btn tiny" onClick={() => onDelete(item.id)} aria-label="删除高亮" title="删除高亮">
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel-empty">{emptyHint}</p>
        )}
      </div>
    </aside>
  )
}
