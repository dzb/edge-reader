import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { MODIFIER } from '../../lib/platform'

interface Props {
  quote: string
  color: string
  note: string
  colors: string[]
  hasNote: boolean
  onSave: (note: string, color: string) => void
  onDelete: () => void
  onCancel: () => void
}

export default function NoteEditor({ quote, color, note, colors, hasNote, onSave, onDelete, onCancel }: Props) {
  const [draft, setDraft] = useState(note)
  const [draftColor, setDraftColor] = useState(color)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textRef.current?.focus()
  }, [])

  function save() {
    onSave(draft.trim(), draftColor)
  }

  return (
    <div className="note-editor">
      <div className="note-editor-head">
        <h3>{hasNote ? '编辑笔记' : '写笔记'}</h3>
        <button className="icon-btn tiny" onClick={onCancel} aria-label="取消编辑">
          <Icon name="close" size={15} />
        </button>
      </div>

      <blockquote className="note-quote" style={{ borderColor: draftColor }}>
        {quote}
      </blockquote>

      <div className="note-color-row">
        <span className="note-color-label">高亮颜色</span>
        <div className="sel-colors note-colors">
          {colors.map((value) => (
            <button
              key={value}
              className={`sel-dot ${draftColor === value ? 'selected' : ''}`}
              style={{ background: value }}
              onClick={() => setDraftColor(value)}
              aria-label="选择高亮颜色"
              aria-pressed={draftColor === value}
            />
          ))}
        </div>
      </div>

      <textarea
        ref={textRef}
        className="note-textarea"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="写下你的理解、联想或感悟…"
        spellCheck={false}
        maxLength={20000}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.stopPropagation()
            save()
          }
        }}
      />

      <div className="note-editor-hint">
        <span>{draft.length}/20000</span>
        <span>{MODIFIER} + Enter 保存</span>
      </div>

      <div className="note-editor-actions">
        <button className="btn note-delete" onClick={onDelete}>
          <Icon name="trash" size={14} /> 删除高亮
        </button>
        <span className="note-action-spacer" />
        <button className="btn" onClick={onCancel}>取消</button>
        <button className="btn primary" onClick={save}>{draft.trim() ? '保存笔记' : '保存高亮'}</button>
      </div>
    </div>
  )
}
