import { useEffect, useRef } from 'react'
import { Icon } from '../Icon'

export interface SearchHit {
  cfi: string
  excerpt: string
  chapter: string
}

interface Props {
  query: string
  onQuery: (q: string) => void
  results: SearchHit[]
  searching: boolean
  progress: { done: number; total: number }
  onJump: (hit: SearchHit) => void
  onClose: () => void
}

function Marked({ text, query }: { text: string; query: string }) {
  const q = query.trim()
  if (!q) return <>{text}</>
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const parts: React.ReactNode[] = []
  let from = 0
  let at = lower.indexOf(needle, from)
  let key = 0
  while (at !== -1) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(
      <mark key={key++}>{text.slice(at, at + q.length)}</mark>,
    )
    from = at + q.length
    at = lower.indexOf(needle, from)
  }
  parts.push(text.slice(from))
  return <>{parts}</>
}

export default function SearchPanel({ query, onQuery, results, searching, progress, onJump, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  return (
    <aside className="panel right search-panel" onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>全书搜索</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭搜索">
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="search-input">
        <Icon name="search" size={17} />
        <input
          ref={inputRef}
          value={query}
          placeholder="输入关键词，搜索整本书"
          onChange={(e) => onQuery(e.target.value)}
          spellCheck={false}
        />
        {query && (
          <button className="icon-btn tiny" onClick={() => onQuery('')} aria-label="清空">
            <Icon name="close" size={14} />
          </button>
        )}
      </div>

      <div className="search-status">
        {searching ? (
          <>
            <span className="spinner small" />
            正在检索 {progress.done}/{progress.total} 章…
          </>
        ) : query.trim() && results.length === 0 ? (
          <span>没有找到「{query.trim()}」</span>
        ) : results.length ? (
          <span>{results.length} 处结果</span>
        ) : (
          <span className="muted">搜索范围：正文全文</span>
        )}
      </div>

      <div className="panel-body">
        <ul className="search-results">
          {results.map((hit, i) => (
            <li key={`${hit.cfi}-${i}`}>
              <button onClick={() => onJump(hit)}>
                <span className="result-chapter">{hit.chapter}</span>
                <span className="result-excerpt">
                  <Marked text={hit.excerpt.replace(/^\.\.\./, '…').replace(/\.\.\.$/, '…')} query={query} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
