import { Loader2, Mic, Square, X } from 'lucide-react'
import { LANGUAGES, languageInfo } from '../../services/speech'
import type { Resolution } from '../../services/speechProviders'
import type { Language, LanguageChoice, VoiceStage } from '../../types'
import { Button, Chip } from '../layout/ui'

const MAIN: Language[] = ['gu-IN', 'hi-IN', 'en-IN']
const OTHERS = LANGUAGES.filter((l) => !MAIN.includes(l.code))

export function LanguagePicker({ value, onChange, disabled, autoAvailable }: {
  value: LanguageChoice
  onChange: (l: LanguageChoice) => void
  disabled?: boolean
  /** Auto-detect needs a server engine. When false the chip is still shown but explains itself. */
  autoAvailable: boolean
}) {
  const other = OTHERS.some((l) => l.code === value) ? value : ''
  return (
    <div className="flex flex-col items-center gap-2">
      <div role="radiogroup" aria-label="Recognition language" className="flex flex-wrap justify-center gap-1.5">
        <Chip role="radio" aria-checked={value === 'auto'} active={value === 'auto'} disabled={disabled} onClick={() => onChange('auto')} title={autoAvailable ? 'Engine detects the language' : 'Needs a server speech engine - not configured'}>
          Auto{!autoAvailable && <span className="ml-1 text-[10px] opacity-70">(needs server)</span>}
        </Chip>
        {MAIN.map((c) => {
          const l = languageInfo(c)
          return (
            <Chip key={c} role="radio" aria-checked={value === c} active={value === c} disabled={disabled} onClick={() => onChange(c)} lang={c.slice(0, 2)}>
              {l.native}<span className="ml-1 text-xs opacity-70">{c}</span>
            </Chip>
          )
        })}
        <label className="sr-only" htmlFor="more-langs">More languages</label>
        <select
          id="more-langs"
          value={other}
          disabled={disabled}
          onChange={(e) => e.target.value && onChange(e.target.value as Language)}
          className={`min-h-9 rounded-full border px-3 text-sm font-medium ${other ? 'border-brand bg-brand text-white' : 'border-line bg-panel text-ink'}`}
        >
          <option value="">More languages…</option>
          {OTHERS.map((l) => <option key={l.code} value={l.code}>{l.label} · {l.native}</option>)}
        </select>
      </div>
      <p className="text-xs text-ink-soft">
        {value === 'auto' ? 'Language is detected by the speech engine.' : `${languageInfo(value).label}: ${languageInfo(value).note}.`}
      </p>
    </div>
  )
}

const STATUS_TEXT: Record<VoiceStage, string> = {
  idle: 'Tap the microphone and speak',
  listening: 'Listening…',
  transcribing: 'Transcribing your recording…',
  processing: 'Understanding what you said…',
  confirming: 'Check the details, then confirm',
  saving: 'Saving…',
  saved: 'Saved',
}

const clock = (ms: number) => `0:${String(Math.floor(ms / 1000)).padStart(2, '0')}`

/** Level bars driven by the real microphone level (server recording) or by simple liveness (browser speech). */
function Meter({ active, level }: { active: boolean; level: number }) {
  return (
    <div aria-hidden className="flex h-8 items-end justify-center gap-[3px]">
      {Array.from({ length: 21 }, (_, i) => {
        const centre = 1 - Math.abs(i - 10) / 11
        const h = active ? Math.max(0.12, Math.min(1, level * 1.4 * centre + 0.08)) : 0.12
        return <span key={i} className={`w-[3px] rounded-full transition-[height] duration-100 ${active ? 'bg-brand' : 'bg-faint'}`} style={{ height: `${h * 100}%` }} />
      })}
    </div>
  )
}

export function MicPanel({ stage, micActive, language, interim, elapsedMs, level, resolution, onStart, onStop, onCancel }: {
  stage: VoiceStage
  micActive: boolean
  language: LanguageChoice
  interim: string
  elapsedMs: number
  level: number
  resolution: Resolution
  onStart: () => void
  onStop: () => void
  onCancel: () => void
}) {
  const listening = stage === 'listening'
  const waiting = stage === 'transcribing' || stage === 'processing' || stage === 'saving'
  const disabled = waiting || resolution.active === 'none'
  const langLabel = language === 'auto' ? 'auto-detect' : languageInfo(language).label
  const server = resolution.active === 'server'
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="relative">
        {listening && micActive && <span aria-hidden className="mic-ring absolute inset-0 rounded-full bg-brand/40" />}
        <button
          aria-label={listening ? 'Stop listening' : 'Start listening'}
          onClick={listening ? onStop : onStart}
          disabled={disabled}
          className={`relative grid h-24 w-24 place-items-center rounded-full text-white shadow-lg ring-4 ring-brand-soft transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:h-28 sm:w-28 ${listening ? 'bg-bad' : 'bg-brand hover:brightness-110'}`}
        >
          {waiting ? <Loader2 size={34} className="animate-spin" /> : listening ? <Square size={30} fill="currentColor" /> : <Mic size={40} />}
        </button>
      </div>
      <p aria-live="polite" className="text-base font-semibold">
        {listening ? (micActive ? `Listening ${language === "auto" ? "(auto-detect)" : `in ${langLabel}`}…` : 'Starting microphone…') : STATUS_TEXT[stage]}
      </p>
      <Meter active={listening && micActive} level={server ? level : listening && micActive ? 0.45 : 0} />
      <p className="min-h-5 max-w-md text-sm italic text-ink-soft" aria-live="off">
        {listening && interim ? `“${interim}”` : listening && micActive && server ? `Recording ${clock(elapsedMs)} · max 0:30` : ' '}
      </p>
      {listening && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}><X size={16} /> Cancel</Button>
          <Button onClick={onStop}><Square size={14} fill="currentColor" /> Done speaking</Button>
        </div>
      )}
    </div>
  )
}
