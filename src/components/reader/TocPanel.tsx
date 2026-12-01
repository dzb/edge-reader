import { useEffect, useMemo, useRef, useState } from 'react'
import type { TocEntry } from '../../types'
import { Icon } from '../Icon'
import { normalizeHref, pct } from '../../lib/util'

function baseName(href: string): string {
  const clean = normalizeHref(href).replace(/^\.\//, '')
  const parts = clean.split('/')
  return decodeURIComponent(parts[parts.length - 1] || clean).toLowerCase()
}

interface Props {
  toc: TocEntry[]
  currentHref: string
  percent: number
  onJump: (href: string) => void
  onClose: () => void
}

export default function TocPanel({ toc, currentHref, percent, onJump, onClose }: Props) {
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

  useEffect(() => {
    if (filter) return
    const frame = requestAnimationFrame(() => activeRef.current?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [filter, currentHref, toc])

  return (
    <aside className="panel left toc-panel" onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>目录</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭目录">
          <Icon name="close" size={18} />
        </button>
      </div>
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
    </aside>
  )
}
