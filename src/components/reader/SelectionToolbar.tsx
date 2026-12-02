import { Icon } from '../Icon'
import { clamp } from '../../lib/util'

interface Props {
  selection: { x: number; y: number; width: number; height: number; text: string }
  colors: string[]
  onHighlight: (color: string) => void
  onCopy: () => void
  onDismiss: () => void
}

export default function SelectionToolbar({ selection, colors, onHighlight, onCopy, onDismiss }: Props) {
  const width = 360
  // Coordinates are relative to .viewer-wrap, which is narrower than the window.
  const container = document.querySelector('.viewer-wrap') as HTMLElement | null
  const bound = Math.max(width + 32, container?.clientWidth ?? window.innerWidth)
  const left = clamp(selection.x + selection.width / 2, width / 2 + 16, Math.max(width / 2 + 16, bound - width / 2 - 16))
  const below = selection.y < 74
  const top = below ? selection.y + selection.height + 10 : selection.y - 10

  return (
    <div
      className={`select-toolbar ${below ? 'below' : ''}`}
      style={{ left, top }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="sel-colors">
        {colors.map((c) => (
          <button key={c} className="sel-dot" style={{ background: c }} onClick={() => onHighlight(c)} aria-label={`用此颜色高亮`} />
        ))}
      </div>
      <span className="sel-divider" />
      <button className="sel-btn" onClick={onCopy} title="复制">
        <Icon name="note" size={15} /> 复制
      </button>
      <button className="sel-btn icon" onClick={onDismiss} aria-label="取消选择">
        <Icon name="close" size={15} />
      </button>
    </div>
  )
}
