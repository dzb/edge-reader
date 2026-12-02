import { useMemo, useRef, useState } from 'react'
import type { BookMeta } from '../types'
import { Icon } from './Icon'
import { fmtBytes, pct, relTime } from '../lib/util'

type SortKey = 'recent' | 'added' | 'title'

interface Props {
  books: BookMeta[]
  busy: string | null
  nativeDragging?: boolean
  onOpen: (book: BookMeta) => void
  onRemove: (book: BookMeta) => void
  onFiles: (files: File[]) => void
}

export default function Library({ books, busy, nativeDragging = false, onOpen, onRemove, onFiles }: Props) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const [dragging, setDragging] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = books.filter(
      (b) => !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q),
    )
    const sorted = [...list]
    if (sort === 'recent') sorted.sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))
    if (sort === 'added') sorted.sort((a, b) => b.addedAt - a.addedAt)
    if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    return sorted
  }, [books, query, sort])

  const current = useMemo(() => {
    const read = books.filter((b) => b.lastOpenedAt).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    return read[0]
  }, [books])

  function pickFiles() {
    fileRef.current?.click()
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    const files = Array.from(e.dataTransfer.files).filter((f) => /\.(epub|pdf|txt)$/i.test(f.name))
    if (files.length) onFiles(files)
  }

  return (
    <div
      className="library"
      onDragEnter={(e) => {
        e.preventDefault()
        dragDepth.current += 1
        if (Array.from(e.dataTransfer.types).includes('Files')) setDragging(true)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        e.preventDefault()
        dragDepth.current -= 1
        if (dragDepth.current <= 0) setDragging(false)
      }}
      onDrop={handleDrop}
      onClick={() => setMenuFor(null)}
    >
      <header className="lib-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="30" height="30">
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#2bb3f3" />
                  <stop offset="1" stopColor="#0078d7" />
                </linearGradient>
              </defs>
              <path
                d="M16 3c7.2 0 13 5.4 13 12.3 0 1.3-.2 2.4-.6 3.4H16.2c-1.9 0-3.4 1.5-3.4 3.4 0 2.6 2 4.4 4.6 4.4 2.7 0 4.6-1.4 5.4-3.3"
                fill="none"
                stroke="url(#g)"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
              <path d="M7 27c-1.7-1.9-2.9-4.3-3.4-7" fill="none" stroke="#61c7f8" strokeWidth="3.4" strokeLinecap="round" />
            </svg>
          </span>
          <div className="brand-text">
            <h1>Edge Reader</h1>
            <p>Classic Edge 阅读体验复刻</p>
          </div>
        </div>

        <div className="lib-tools">
          <label className="search-box">
            <Icon name="search" size={17} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索书名或作者"
              aria-label="搜索书名或作者"
            />
            {query && (
              <button className="search-clear" onClick={() => setQuery('')} aria-label="清除">
                <Icon name="close" size={14} />
              </button>
            )}
          </label>
          <button className="btn primary" onClick={pickFiles} disabled={!!busy}>
            <Icon name="plus" size={17} />
            导入书籍
          </button>
        </div>
      </header>

      <main className="lib-main">
        {current && !query && (
          <section className="continue-card" onClick={() => onOpen(current)}>
            <div
              className="continue-bg"
              style={current.cover ? { backgroundImage: `url(${current.cover})` } : undefined}
            />
            <div className="continue-cover">
              {current.cover ? (
                <img src={current.cover} alt="" />
              ) : (
                <div className="cover-fallback small">{current.title}</div>
              )}
            </div>
            <div className="continue-info">
              <span className="eyebrow">继续阅读</span>
              <h2>{current.title}</h2>
              <p>{current.author}</p>
              <div className="continue-progress">
                <div className="bar">
                  <span style={{ width: `${Math.round((current.progress ?? 0) * 100)}%` }} />
                </div>
                <span className="meta">
                  {pct(current.progress)} · {relTime(current.lastOpenedAt)}
                </span>
              </div>
            </div>
            <button className="btn primary flat continue-btn" onClick={(e) => { e.stopPropagation(); onOpen(current) }}>
              打开书卷
              <Icon name="chevron-right" size={16} />
            </button>
          </section>
        )}

        <div className="shelf-head">
          <h2>
            全部书籍 <span className="count">{books.length}</span>
          </h2>
          <div className="sort">
            {(
              [
                ['recent', '最近阅读'],
                ['added', '最近添加'],
                ['title', '书名'],
              ] as [SortKey, string][]
            ).map(([key, label]) => (
              <button key={key} className={sort === key ? 'on' : ''} onClick={() => setSort(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="empty">
            <div className="empty-art">
              <Icon name="book" size={54} />
            </div>
            <h3>{books.length ? '没有匹配的书籍' : '书架还是空的'}</h3>
            <p>
              {books.length
                ? '换个关键词试试。'
                : '把 EPUB、PDF 或 TXT 拖进窗口，导入后会保留在你的本机书架里。'}
            </p>
            {!books.length && (
              <button className="btn primary" onClick={pickFiles}>
                <Icon name="upload" size={17} />
                选择书籍文件
              </button>
            )}
          </div>
        ) : (
          <div className="grid">
            {visible.map((book) => (
              <article key={book.id} className="book-card">
                <button
                  className="cover"
                  onClick={() => onOpen(book)}
                  title={`打开《${book.title}》`}
                  style={book.cover ? undefined : { background: coverGradient(book.title) }}
                >
                  {book.cover ? <img src={book.cover} alt="" loading="lazy" /> : <span className="cover-title">{book.title}</span>}
                  {(book.kind ?? 'epub') !== 'epub' && <span className={`kind-badge ${book.kind ?? ''}`}>{(book.kind ?? '').toUpperCase()}</span>}
                  <span className="cover-veil">
                    <span className="cover-open">
                      <Icon name="book" size={16} /> {book.progress ? '继续阅读' : '开始阅读'}
                    </span>
                  </span>
                  {!!book.progress && (
                    <span className="cover-progress">
                      <span style={{ width: `${Math.round((book.progress ?? 0) * 100)}%` }} />
                    </span>
                  )}
                </button>

                <div className="card-menu-wrap">
                  <button
                    className="icon-btn tiny card-more"
                    onClick={(e) => {
                      e.stopPropagation()
                      setMenuFor(menuFor === book.id ? null : book.id)
                    }}
                    aria-label="更多操作"
                  >
                    <Icon name="more" size={16} />
                  </button>
                  {menuFor === book.id && (
                    <div className="card-menu" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => onOpen(book)}>
                        <Icon name="book" size={15} /> 打开
                      </button>
                      <div className="menu-meta">
                        {fmtBytes(book.size)} · 导入于 {relTime(book.addedAt)}
                      </div>
                      <button className="danger" onClick={() => { setMenuFor(null); onRemove(book) }}>
                        <Icon name="trash" size={15} /> 从书架移除
                      </button>
                    </div>
                  )}
                </div>

                <h3 className="card-title" title={book.title}>
                  {book.title}
                </h3>
                <p className="card-author">{book.author}</p>
              </article>
            ))}
          </div>
        )}
      </main>

      <input
        ref={fileRef}
        type="file"
        accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />

      {(dragging || nativeDragging) && (
        <div className="drop-veil">
          <div className="drop-box">
            <Icon name="upload" size={40} />
            <h3>松开即可加入书架</h3>
            <p>支持 .epub / .pdf / .txt 文件，可一次拖入多本</p>
          </div>
        </div>
      )}

      {busy && (
        <div className="busy">
          <span className="spinner" />
          {busy}
        </div>
      )}
    </div>
  )
}

function coverGradient(seed: string): string {
  const hues = [210, 190, 160, 30, 340, 265]
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 997
  const hue = hues[h % hues.length]
  return `linear-gradient(150deg, hsl(${hue} 46% 42%), hsl(${(hue + 28) % 360} 52% 26%))`
}
