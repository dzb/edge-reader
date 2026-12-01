import { Icon } from '../Icon'

interface Props {
  paused: boolean
  rate: number
  voiceURI: string
  voices: SpeechSynthesisVoice[]
  currentText: string
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onRate: (rate: number) => void
  onVoice: (uri: string) => void
}

export default function ReadAloudBar({
  paused,
  rate,
  voiceURI,
  voices,
  currentText,
  onPause,
  onResume,
  onStop,
  onRate,
  onVoice,
}: Props) {
  const zh = voices.filter((v) => /zh|chinese|中文/i.test(`${v.lang} ${v.name}`))
  const list = zh.length ? zh : voices

  return (
    <div className="read-bar" role="region" aria-label="朗读控制">
      <div className={`read-wave ${paused ? 'paused' : ''}`} aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="read-text" title={currentText}>
        {currentText || '准备朗读…'}
      </div>
      <button
        className="read-play"
        onClick={paused ? onResume : onPause}
        aria-label={paused ? '继续朗读' : '暂停朗读'}
      >
        <Icon name={paused ? 'play' : 'pause'} size={18} />
      </button>
      <label className="read-select" title="语速">
        <select value={rate} onChange={(e) => onRate(Number(e.target.value))} aria-label="语速">
          {[0.8, 1, 1.2, 1.5, 2].map((r) => (
            <option key={r} value={r}>
              {r.toFixed(1)}×
            </option>
          ))}
        </select>
      </label>
      {list.length > 0 && (
        <label className="read-select wide" title="声音">
          <select value={voiceURI} onChange={(e) => onVoice(e.target.value)} aria-label="声音">
            {list.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name.replace(/^(Microsoft|Apple)\s+/, '').replace(/\s+Desktop.*$/, '')}
              </option>
            ))}
          </select>
        </label>
      )}
      <button className="read-close" onClick={onStop} aria-label="结束朗读">
        <Icon name="close" size={17} />
      </button>
    </div>
  )
}
