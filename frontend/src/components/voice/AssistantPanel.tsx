import { Languages, Pause, Play, RotateCcw, Square, Volume2, VolumeX, Wrench } from 'lucide-react'
import { useTts } from '../../hooks/useTts'
import { languageInfo } from '../../services/speech'
import { noVoiceMessage, readbackPlan, tts } from '../../services/tts'
import type { Language, LocalizedText } from '../../types'
import { Button } from '../layout/ui'

const LANG_NAME = { en: 'English', hi: 'Hindi', gu: 'Gujarati' } as const

/** Animated bars while GarageBol is speaking (decorative; the live status text carries the meaning). */
function Equalizer({ on }: { on: boolean }) {
  return (
    <span aria-hidden className="flex h-5 items-end gap-[3px]">
      {[0, 1, 2, 3].map((i) => <span key={i} className={`w-[3px] rounded-full bg-brand ${on ? 'idle-bar' : ''}`} style={{ height: on ? '100%' : '30%', animationDelay: `${i * 140}ms` }} />)}
    </span>
  )
}

/**
 * GarageBol's spoken answer: what it says (always shown as text), the voice controls, and an honest voice status.
 * It speaks ONLY in a voice made for that language. If none is installed it says so and offers an explicit, user-chosen
 * alternative (read it in Hindi / English) - it never reads Gujarati with an unrelated voice.
 */
export function AssistantPanel({ said, lang, id, rate, voiceUris, autoSpeak }: {
  said: LocalizedText
  lang: Language
  /** Identifies this reply (used so a manual Play never collides with the automatic one). */
  id: string
  rate?: number
  voiceUris?: Record<string, string>
  autoSpeak: boolean
}) {
  const state = useTts()
  const plan = readbackPlan(lang, said)
  const mine = state.text === plan.text // the engine's current/last text is THIS reply
  const status = mine ? state.status : 'idle'
  const speaking = status === 'speaking'
  const loading = status === 'loading'
  const paused = status === 'paused'
  const supported = tts.supported()
  const noVoice = supported && (mine ? state.issue === 'no-voice' : state.voicesReady && tts.voicesFor(plan.lang).length === 0)
  const issue = !supported ? 'This browser cannot speak, so the reply is shown as text only.' : mine && state.issue && state.issue !== 'no-voice' ? state.issueMessage : null
  const canHear = (l: Language) => tts.voicesFor(l).length > 0
  const play = (forLang: Language = plan.lang, text = plan.text, suffix = 'play') =>
    void tts.speak({ key: `${id}:${suffix}`, text, lang: forLang, voiceUri: voiceUris?.[forLang], rate, force: true })
  const finished = mine && status === 'idle' && !state.issue && state.key !== null

  const live = loading ? 'Getting the voice ready…' : speaking ? 'Speaking…' : paused ? 'Paused' : finished ? 'Finished' : noVoice || issue ? 'Not spoken' : autoSpeak ? 'Ready' : 'Press Play to hear it'
  return (
    <div className="rise rounded-2xl border border-brand/20 bg-brand-soft/60 p-4 sm:p-5" data-testid="assistant-panel">
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-on-brand shadow-card"><Wrench size={18} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="t-label text-brand-dark">GarageBol says</p>
            <span className="t-small inline-flex items-center gap-1.5 text-ink-soft"><Languages size={13} aria-hidden /> {LANG_NAME[plan.short]}</span>
          </div>
          <p className="mt-1 text-lg font-medium leading-snug" lang={plan.short}>{said[plan.short]}</p>
          {plan.short === 'en' && lang !== 'en-IN' && (
            <p className="t-small mt-1 text-ink-soft">{languageInfo(lang).label} replies are read in English for now.</p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {paused
              ? <Button size="sm" onClick={() => tts.resume()}><Play size={14} /> Resume</Button>
              : <Button size="sm" disabled={speaking || loading || !supported} onClick={() => play()}><Play size={14} /> Play</Button>}
            <Button size="sm" variant="secondary" disabled={!speaking} onClick={() => tts.pause()}><Pause size={14} /> Pause</Button>
            <Button size="sm" variant="secondary" disabled={!speaking && !paused && !loading} onClick={() => tts.stop()}><Square size={13} fill="currentColor" /> Stop</Button>
            <Button size="sm" variant="ghost" disabled={!supported} onClick={() => play()} aria-label="Replay"><RotateCcw size={14} /> Replay</Button>
            <span role="status" aria-live="polite" className="t-small ml-auto inline-flex items-center gap-2 text-ink-soft">
              <Equalizer on={speaking || loading} />{live}{speaking && state.voiceName ? ` · ${state.voiceName}` : ''}
            </span>
          </div>

          {(noVoice || issue) && (
            <div className="mt-3 rounded-lg border border-wait/30 bg-wait-soft p-3 text-sm text-wait" role="note">
              <p className="flex items-start gap-2 font-medium"><VolumeX size={16} className="mt-0.5 shrink-0" aria-hidden /> {issue ?? (mine ? state.issueMessage : null) ?? noVoiceMessage(plan.lang)}</p>
              {noVoice && (canHear('hi-IN') || canHear('en-IN')) && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="t-small">Or hear it in:</span>
                  {plan.short !== 'hi' && canHear('hi-IN') && <Button size="sm" variant="secondary" onClick={() => play('hi-IN', said.hi, 'hi')}><Volume2 size={14} /> Hindi</Button>}
                  {plan.short !== 'en' && canHear('en-IN') && <Button size="sm" variant="secondary" onClick={() => play('en-IN', said.en, 'en')}><Volume2 size={14} /> English</Button>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
