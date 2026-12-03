import type { ReaderSettings } from '../../types'
import { PALETTES } from '../../lib/theme'
import { Icon } from '../Icon'

interface Props {
  settings: ReaderSettings
  scope: 'global' | 'book'
  onScopeChange: (scope: 'global' | 'book') => void
  onChange: (patch: Partial<ReaderSettings>) => void
  onReset: () => void
  onClose: () => void
}

export default function SettingsPanel({ settings, scope, onScopeChange, onChange, onReset, onClose }: Props) {
  const publisher = settings.fontSource === 'publisher'
  const readerFont = settings.fontSource === 'reader'

  return (
    <aside className="panel right settings-panel" onClick={(e) => e.stopPropagation()}>
      <div className="panel-head">
        <h2>阅读设置</h2>
        <button className="icon-btn" onClick={onClose} aria-label="关闭设置">
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="panel-body">
        <section className="setting">
          <h3>应用范围</h3>
          <div className="segmented">
            <button className={scope === 'global' ? 'on' : ''} onClick={() => onScopeChange('global')}>
              全局默认
            </button>
            <button className={scope === 'book' ? 'on' : ''} onClick={() => onScopeChange('book')}>
              仅本书
            </button>
          </div>
          <p className="panel-hint">
            {scope === 'global'
              ? '应用到所有「跟随全局」的书；已有独立设置的书不受影响。'
              : '只影响当前这本书，其他书继续使用全局设置。'}
          </p>
        </section>

        <section className="setting">
          <h3>排版来源</h3>
          <div className="segmented">
            <button
              className={settings.fontSource === 'publisher' ? 'on' : ''}
              title="完全尊重书内 CSS：字体、字号、行距、缩进都由出版商决定，只替换主题配色"
              onClick={() => onChange({ fontSource: 'publisher' })}
            >
              出版商版式
            </button>
            <button
              className={settings.fontSource === 'publisher-font' ? 'on' : ''}
              title="保留书内嵌字体，只覆盖字号、行距、缩进"
              onClick={() => onChange({ fontSource: 'publisher-font' })}
            >
              出版商字体+阅读器字号
            </button>
            <button
              className={settings.fontSource === 'reader' ? 'on' : ''}
              title="用阅读器选择的字体、字号、行距、版心"
              onClick={() => onChange({ fontSource: 'reader' })}
            >
              阅读器版式
            </button>
          </div>
          <p className="panel-hint">
            {publisher
              ? '当前保留书内全部排版，字号/行距/缩进等选项不生效。'
              : settings.fontSource === 'publisher-font'
                ? '当前保留书内嵌字体，字号、行距、缩进由阅读器覆盖。'
                : '当前使用阅读器字体与全部排版参数。'}
          </p>
        </section>

        <section className="setting">
          <h3>主题</h3>
          <div className="theme-row">
            {(Object.keys(PALETTES) as (keyof typeof PALETTES)[]).map((key) => {
              const p = PALETTES[key]
              const active = settings.theme === key
              return (
                <button
                  key={key}
                  className={`theme-chip ${active ? 'on' : ''}`}
                  onClick={() => onChange({ theme: key })}
                  style={{ background: p.page, color: p.text, borderColor: active ? p.accent : undefined }}
                >
                  <span className="theme-preview" style={{ background: p.page, borderColor: p.line }}>
                    <i style={{ background: p.text }} />
                    <i style={{ background: p.text, width: '60%' }} />
                    <i style={{ background: p.text, width: '78%' }} />
                  </span>
                  {p.label}
                  {active && <Icon name="check" size={14} />}
                </button>
              )
            })}
          </div>
        </section>

        {!publisher && (
          <>
            <section className="setting">
              <h3>
                字号 <span className="value">{settings.fontSize}px</span>
              </h3>
              <input
                type="range"
                min={15}
                max={30}
                step={1}
                value={settings.fontSize}
                onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              />
            </section>

            <section className="setting">
              <h3>
                行距 <span className="value">{settings.lineHeight.toFixed(2)}</span>
              </h3>
              <input
                type="range"
                min={1.4}
                max={2.4}
                step={0.05}
                value={settings.lineHeight}
                onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
              />
            </section>
          </>
        )}

        {readerFont && (
          <section className="setting">
            <h3>字体</h3>
            <div className="segmented">
              {(
                [
                  ['serif', '宋体'],
                  ['sans', '黑体'],
                  ['kai', '楷体'],
                ] as [ReaderSettings['font'], string][]
              ).map(([key, label]) => (
                <button key={key} className={settings.font === key ? 'on' : ''} onClick={() => onChange({ font: key })}>
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        {!publisher && (
          <section className="setting">
            <h3>版心宽度</h3>
            <div className="segmented">
              {(
                [
                  ['narrow', '窄'],
                  ['medium', '中'],
                  ['wide', '宽'],
                ] as [ReaderSettings['measure'], string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={settings.measure === key ? 'on' : ''}
                  onClick={() => onChange({ measure: key })}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="setting">
          <h3>分页</h3>
          <div className="segmented">
            <button
              className={settings.spread === 'auto' ? 'on' : ''}
              title="宽度足够时双页，空间不足时自动单页"
              onClick={() => onChange({ spread: 'auto' })}
            >
              自动
            </button>
            <button className={settings.spread === 'single' ? 'on' : ''} onClick={() => onChange({ spread: 'single' })}>
              单页
            </button>
          </div>
        </section>

        {!publisher && (
          <section className="setting switches">
            <label className="switch-row">
              <span>首行缩进</span>
              <button
                className={`switch ${settings.indent ? 'on' : ''}`}
                role="switch"
                aria-checked={settings.indent}
                onClick={() => onChange({ indent: !settings.indent })}
              >
                <i />
              </button>
            </label>
            <label className="switch-row">
              <span>两端对齐</span>
              <button
                className={`switch ${settings.justify ? 'on' : ''}`}
                role="switch"
                aria-checked={settings.justify}
                onClick={() => onChange({ justify: !settings.justify })}
              >
                <i />
              </button>
            </label>
          </section>
        )}

        <section className="setting">
          <button className="settings-reset" onClick={onReset}>
            {scope === 'book' ? '恢复为全局设置' : '恢复默认设置'}
          </button>
        </section>

        <p className="panel-hint">排版变化会重新分页，书签与高亮会跟随文字位置。</p>
      </div>
    </aside>
  )
}
