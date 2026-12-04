import { useEffect, useRef } from 'react'
import { Icon } from '../Icon'
import { HIGHLIGHT_COLORS, PEN_COLORS } from '../../lib/colors'

export type InkTool = 'pen' | 'marker' | 'eraser'


interface Props {
  tool: InkTool
  color: string
  width: number
  count: number
  onTool: (tool: InkTool) => void
  onColor: (color: string) => void
  onWidth: (width: number) => void
  onUndo: () => void
  onClear: () => void
  onDone: () => void
}

export default function InkToolbar({ tool, color, width, count, onTool, onColor, onWidth, onUndo, onClear, onDone }: Props) {
  const lastColors = useRef({ pen: PEN_COLORS[0], marker: HIGHLIGHT_COLORS[0] })
  const palette = tool === 'marker' ? HIGHLIGHT_COLORS : PEN_COLORS

  useEffect(() => {
    if (tool === 'marker' && HIGHLIGHT_COLORS.includes(color)) lastColors.current.marker = color
    if (tool !== 'marker' && PEN_COLORS.includes(color)) lastColors.current.pen = color
  }, [color, tool])

  function chooseTool(next: InkTool) {
    if (next === 'eraser') {
      onTool(next)
      return
    }
    const nextPalette = next === 'marker' ? HIGHLIGHT_COLORS : PEN_COLORS
    const remembered = next === 'marker' ? lastColors.current.marker : lastColors.current.pen
    onTool(next)
    if (!nextPalette.includes(color)) {
      onColor(nextPalette.includes(remembered) ? remembered : nextPalette[0])
    }
  }

  return (
    <div className="ink-toolbar" role="toolbar" aria-label="墨迹工具">
      <div className="ink-group">
        <button className={`ink-btn ${tool === 'pen' ? 'on' : ''}`} onClick={() => chooseTool('pen')} title="钢笔">
          <Icon name="pen" size={18} />
        </button>
        <button className={`ink-btn ${tool === 'marker' ? 'on' : ''}`} onClick={() => chooseTool('marker')} title="荧光笔">
          <Icon name="marker" size={18} />
        </button>
        <button className={`ink-btn ${tool === 'eraser' ? 'on' : ''}`} onClick={() => chooseTool('eraser')} title="橡皮擦">
          <Icon name="eraser" size={18} />
        </button>
      </div>

      <div className="ink-group colors">
        {palette.map((c) => (
          <button
            key={c}
            className={`dot ${color === c ? 'on' : ''}`}
            style={{ background: c }}
            onClick={() => {
              onColor(c)
              if (tool === 'eraser') onTool('pen')
            }}
            aria-label={`颜色 ${c}`}
          />
        ))}
      </div>

      <div className="ink-group width">
        <span className="ink-width-dot" style={{ width: Math.min(16, width * 3), height: Math.min(16, width * 3), background: tool === 'eraser' ? '#999' : color }} />
        <input
          type="range"
          min={1}
          max={5}
          step={0.2}
          value={width}
          onChange={(e) => onWidth(Number(e.target.value))}
          aria-label="笔画粗细"
        />
      </div>

      <div className="ink-group">
        <button className="ink-btn" onClick={onUndo} title="撤销" disabled={!count}>
          <Icon name="undo" size={18} />
        </button>
        <button className="ink-btn" onClick={onClear} title="清除本页" disabled={!count}>
          <Icon name="trash" size={17} />
        </button>
      </div>

      <button className="ink-done" onClick={onDone}>
        完成
      </button>
    </div>
  )
}
