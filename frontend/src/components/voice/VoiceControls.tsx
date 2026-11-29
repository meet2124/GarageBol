import { useEffect, useState } from 'react'
import type { ButtonHTMLAttributes } from 'react'
import { Check, Loader2, Mic, Square, X } from 'lucide-react'
import { MAX_RECORDING_MS } from '../../services/recorder'
import { LANGUAGES, languageInfo } from '../../services/speech'
import type { Resolution } from '../../services/speechProviders'
import type { Language, LanguageChoice, VoiceStage } from '../../types'
import { Button } from '../layout/ui'

const MAIN: Language[] = ['gu-IN', 'hi-IN', 'en-IN']
const OTHERS = LANGUAGES.filter((l) => !MAIN.includes(l.code))

/** One option of the segmented language control. Same accessibility contract as a radio button. */
function Seg({ active, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...p}
      className={`relative flex min-h-12 flex-col items-center justify-center rounded-lg px-1.5 text-sm font-semibold leading-tight transition duration-150 disabled:opacity-50 ${active ? 'bg-brand text-on-brand shadow-card' : 'text-ink hover:bg-panel'} ${className}`}
    >
      {active && <Check size={12} strokeWidth={3} aria-hidden className="absolute right-1.5 top-1.5" />}
      {children}
    </button>
  )
}

export function LanguagePicker({ value, onChange, disabled, autoAvailable }: {
  value: LanguageChoice
  onChange: (l: LanguageChoice) => void
  disabled?: boolean
  /** Auto-detect needs a server engine. When false the option is still shown but explains itself. */
  autoAvailable: boolean
}) {
  const other = OTHERS.some((l) => l.code === value) ? value : ''
  return (
    <div className="flex flex-col items-stretch gap-2">
      <div role="radiogroup" aria-label="Recognition language" className="grid w-full grid-cols-4 gap-1 rounded-xl border border-line bg-panel-2 p-1">
        <Seg role="radio" aria-checked={value === 'auto'} active={value === 'auto'} disabled={disabled} onClick={() => onChange('auto')} title={autoAvailable ? 'The engine detects the language' : 'Needs a server speech engine - not configured'}>
          Auto{!autoAvailable && <span className="text-[10px] font-normal opacity-75">(needs server)</span>}
        </Seg>
        {MAIN.map((c) => {
          const l = languageInfo(c)
          return (
            <Seg key={c} role="radio" aria-checked={value === c} active={value === c} disabled={disabled} onClick={() => onChange(c)} lang={c.slice(0, 2)}>
              {l.native}<span className="text-[10px] font-normal opacity-75">{c}</span>
            </Seg>
          )
        })}
      </div>
      <div className="flex w-full justify-center">
        <label className="sr-only" htmlFor="more-langs">More languages</label>
        <select
          id="more-langs"
          value={other}
          disabled={disabled}
          onChange={(e) => e.target.value && onChange(e.target.value as Language)}
          className={`min-h-9 rounded-lg border px-3 text-sm font-medium transition ${other ? 'border-brand bg-brand text-on-brand' : 'border-line bg-panel text-ink hover:bg-panel-2'}`}
        >
          <option value="">More languages…</option>
          {OTHERS.map((l) => <option key={l.code} value={l.code}>{l.label} · {l.native}</option>)}
        </select>
      </div>
      <p className="t-small text-center text-ink-soft">
        {value === 'auto' ? 'Language is detected by the speech engine.' : `${languageInfo(value).label}: ${languageInfo(value).note}.`}
      </p>
    </div>
  )
}

const STATUS_TEXT: Record<VoiceStage, string> = {
  idle: 'Tap the microphone and speak',
  listening: 'Listening…',
  transcribing: 'Uploading and transcribing your recording…',
  processing: 'Understanding what you said…',
  confirming: 'Check the details, then confirm',
  saving: 'Saving…',
  saved: 'Saved',
}

const clock = (ms: number) => `0:${String(Math.floor(ms / 1000)).padStart(2, '0')}`
const BARS = 40

/**
 * Recording waveform. On the recording path the bars are the REAL microphone level (one sample per progress tick, newest on the
 * right). Browser speech gives no audio level, so there the bars only pulse to show it is listening - never a fake waveform.
 */
export function Waveform({ active, live, level, tick }: { active: boolean; live: boolean; level: number; tick: number }) {
  const [hist, setHist] = useState<number[]>(() => Array(BARS).fill(0))
  useEffect(() => { if (active && live) setHist((h) => [...h.slice(1), level]) }, [tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!active) setHist(Array(BARS).fill(0)) }, [active])
  const pulsing = active && !live
  return (
    <div data-testid="waveform" aria-hidden className="flex h-12 w-full max-w-xs items-center justify-center gap-[3px] rounded-xl bg-panel/70 px-3">
      {hist.map((v, i) => {
        const h = pulsing ? 1 : Math.max(0.1, Math.min(1, v * 1.5))
        return (
          <span
            key={i}
            className={`w-[3px] rounded-full transition-[height] duration-100 ${pulsing ? 'idle-bar bg-brand' : active ? 'bg-brand' : 'bg-faint'}`}
            style={{ height: `${h * 100}%`, animationDelay: pulsing ? `${(i % 8) * 120}ms` : undefined }}
          />
        )
      })}
    </div>
  )
}

export function MicPanel({ stage, micActive, language, interim, elapsedMs, level, resolution, hasError = false, onStart, onStop, onCancel }: {
  stage: VoiceStage
  micActive: boolean
  language: LanguageChoice
  interim: string
  elapsedMs: number
  level: number
  resolution: Resolution
  /** An error is showing: the stage is tinted so the problem is visible next to the microphone too. */
  hasError?: boolean
  onStart: () => void
  onStop: () => void
  onCancel: () => void
}) {
  const listening = stage === 'listening'
  const waiting = stage === 'transcribing' || stage === 'processing' || stage === 'saving'
  const disabled = waiting || resolution.active === 'none'
  const langLabel = language === 'auto' ? 'auto-detect' : languageInfo(language).label
  const server = resolution.active === 'server'
  // The tint follows the REAL stage: recording = red, working = blue, ready to confirm = green, a problem = red outline, otherwise neutral.
  const tint = listening ? 'border-bad/30 bg-bad-soft/60'
    : waiting ? 'border-brand/25 bg-brand-soft/60'
    : stage === 'confirming' ? 'border-ok/30 bg-ok-soft/50'
    : hasError ? 'border-bad/30 bg-panel-2/50'
    : 'border-line bg-panel-2/50'
  return (
    <div className={`flex flex-col items-center gap-3 rounded-2xl border px-4 py-6 text-center transition-colors duration-200 ${tint}`}>
      <div className="relative">
        {listening && micActive && <span aria-hidden className="mic-ring absolute inset-0 rounded-full bg-brand/40" />}
        <button
          aria-label={listening ? 'Stop listening' : 'Start listening'}
          onClick={listening ? onStop : onStart}
          disabled={disabled}
          className={`relative grid h-24 w-24 place-items-center rounded-full text-on-brand shadow-pop ring-8 transition duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:h-28 sm:w-28 ${listening ? 'bg-bad ring-bad/20' : 'bg-brand ring-brand/15 hover:bg-brand-dark'}`}
        >
          {waiting ? <Loader2 size={34} className="animate-spin" /> : listening ? <Square size={30} fill="currentColor" /> : <Mic size={40} />}
        </button>
      </div>
      <p aria-live="polite" className="text-[1.0625rem] font-semibold leading-6">
        {listening ? (micActive ? `Listening ${language === 'auto' ? '(auto-detect)' : `in ${langLabel}`}…` : 'Starting microphone…') : STATUS_TEXT[stage]}
      </p>
      <Waveform active={listening && micActive} live={server} level={level} tick={elapsedMs} />
      <p className="t-small min-h-5 max-w-md tabular-nums text-ink-soft" aria-live="off">
        {listening && interim ? `“${interim}”` : listening && micActive && server ? `Recording ${clock(elapsedMs)} · max ${clock(MAX_RECORDING_MS)}` : ' '}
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
