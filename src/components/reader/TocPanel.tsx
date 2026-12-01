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
      <div className="panel-body">
        {toc.length === 0 ? (
          <p className="panel-empty">这本书没有提供目录。</p>
        ) : (
          <ul className="toc-list">
            {toc.map((item) => {
              const isActive = baseName(item.href) === active
              return (
                <li key={`${item.id}-${item.href}`} style={{ paddingLeft: 10 + item.depth * 14 }}>
                  <button className={isActive ? 'active' : ''} onClick={() => onJump(item.href)} title={item.label}>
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
