import { Mic, Square, X } from 'lucide-react'
import { LANGUAGES } from '../../services/speech'
import type { Language, VoiceStage } from '../../types'
import { Button } from '../layout/ui'

export function Waveform({ active }: { active: boolean }) {
  return (
    <div aria-hidden className="flex h-10 items-center justify-center gap-1">
      {Array.from({ length: 15 }, (_, i) => (
        <span
          key={i}
          className={`wave-bar w-1.5 rounded-full ${active ? 'bg-brand' : 'bg-slate-300'}`}
          style={{ height: 36, animationDelay: `${(i % 5) * 0.12}s`, animationPlayState: active ? 'running' : 'paused', transform: active ? undefined : 'scaleY(0.2)' }}
        />
      ))}
    </div>
  )
}

export function LanguagePicker({ value, onChange, disabled }: { value: Language; onChange: (l: Language) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Recognition language" className="flex flex-wrap justify-center gap-2">
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          role="radio"
          aria-checked={value === l.code}
          disabled={disabled}
          onClick={() => onChange(l.code)}
          className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${value === l.code ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:bg-slate-50'} disabled:opacity-50`}
        >
          {l.native} <span className="opacity-70">· {l.code}</span>
        </button>
      ))}
    </div>
  )
}

const STATUS_TEXT: Record<VoiceStage, string> = {
  idle: 'Tap the microphone and speak',
  listening: 'Listening…',
  processing: 'Understanding what you said…',
  confirming: 'Check the details, then confirm',
  saving: 'Saving…',
  saved: 'Saved',
}

export function MicPanel({ stage, micActive, language, interim, onStart, onStop, onCancel, supported }: {
  stage: VoiceStage
  micActive: boolean
  language: Language
  interim: string
  supported: boolean
  onStart: () => void
  onStop: () => void
  onCancel: () => void
}) {
  const listening = stage === 'listening'
  const busy = stage === 'processing' || stage === 'saving'
  const lang = LANGUAGES.find((l) => l.code === language)!
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="relative">
        {listening && micActive && <span aria-hidden className="mic-ring absolute inset-0 rounded-full bg-brand/40" />}
        <button
          aria-label={listening ? 'Stop listening' : 'Start listening'}
          onClick={listening ? onStop : onStart}
          disabled={busy || !supported}
          className={`relative grid h-28 w-28 place-items-center rounded-full text-white shadow-lg transition-colors disabled:bg-slate-300 ${listening ? 'bg-bad' : 'bg-brand hover:bg-brand-dark'}`}
        >
          {listening ? <Square size={36} fill="currentColor" /> : <Mic size={44} />}
        </button>
      </div>
      <p aria-live="polite" className="text-lg font-bold">
        {listening ? (micActive ? `Listening in ${lang.label}…` : 'Starting microphone…') : STATUS_TEXT[stage]}
      </p>
      <Waveform active={listening && micActive} />
      <p className="min-h-6 max-w-md text-sm italic text-ink-soft" aria-live="off">{listening && interim ? `“${interim}”` : ' '}</p>
      {listening && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}><X size={18} /> Cancel</Button>
          <Button onClick={onStop}><Square size={16} fill="currentColor" /> Done speaking</Button>
        </div>
      )}
      {!supported && <p className="text-sm font-medium text-wait">Speech recognition is not available in this browser - use the text box below.</p>}
    </div>
  )
}
