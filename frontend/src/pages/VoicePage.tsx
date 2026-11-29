import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ClipboardCheck, Keyboard, Mic, Radio, Send, Undo2 } from 'lucide-react'
import { JobPreview } from '../components/jobs/JobPreview'
import { Badge, Button, Card, IconTile, inputClass, Notice, PageHeader, Stepper, type Step } from '../components/layout/ui'
import { AssistantPanel } from '../components/voice/AssistantPanel'
import { LanguagePicker, MicPanel } from '../components/voice/VoiceControls'
import { TranscriptCard } from '../components/voice/TranscriptCard'
import { useSettings } from '../hooks/useSettings'
import { useVoiceJob } from '../hooks/useVoiceJob'
import { formatRegistration } from '../utils/format'

const HINTS = [
  'Activa hai, number GJ 05 AB 1234. Front brake problem hai aur engine oil change karna hai.',
  'Nahi, front nahi, rear brake.',
  'Oil change bhi add karo.',
  'Air filter remove kar do.',
  'Is gaadi mein pichhli baar kya repair hua tha?',
]

const STEPS: Step[] = [
  { key: 'record', label: 'Record' },
  { key: 'transcribe', label: 'Transcribe' },
  { key: 'review', label: 'Review' },
  { key: 'confirm', label: 'Confirm' },
]

const HOW: { title: string; text: string }[] = [
  { title: 'Pick a language', text: 'Choose Gujarati, Hindi or English - or Auto - and tap the microphone.' },
  { title: 'Say the number and the work', text: 'Mixing languages is fine. Say the vehicle number slowly.' },
  { title: 'Check what I heard', text: 'Look at the highlighted fields. I read the job back to you.' },
  { title: 'Confirm to save', text: 'Say or tap confirm - only then is the job saved.' },
]

type V = ReturnType<typeof useVoiceJob>
const plateOk = (v: V) => !v.plateCheck || v.plateCheck.acknowledged

/** Which of the four steps the mechanic is on. Derived from real state, never from timers. */
function stepFor(v: V): number {
  switch (v.stage) {
    case 'idle': case 'listening': return 0
    case 'transcribing': case 'processing': return 1
    case 'confirming': return v.canConfirm && plateOk(v) ? 3 : 2
    case 'saving': return 3
    default: return STEPS.length // saved: everything done
  }
}

function stateBadge(v: V): { tone: 'neutral' | 'brand' | 'ok' | 'wait' | 'bad'; label: string } {
  if (v.error && (v.stage === 'idle' || v.stage === 'confirming')) return { tone: 'bad', label: 'Needs attention' }
  switch (v.stage) {
    case 'listening': return { tone: 'bad', label: 'Recording' }
    case 'transcribing': return { tone: 'brand', label: 'Uploading & transcribing' }
    case 'processing': return { tone: 'brand', label: 'Interpreting' }
    case 'confirming': return v.canConfirm && plateOk(v) ? { tone: 'ok', label: 'Ready for confirmation' } : { tone: 'wait', label: 'Needs correction' }
    case 'saving': return { tone: 'brand', label: 'Saving' }
    case 'saved': return { tone: 'ok', label: 'Saved' }
    default: return { tone: 'neutral', label: 'Ready to record' }
  }
}

export default function VoicePage() {
  const settings = useSettings()
  const v = useVoiceJob(settings)
  const [text, setText] = useState('')
  const lang = settings.language === 'auto' ? 'hi-IN' : settings.language
  const busy = v.stage === 'processing' || v.stage === 'saving' || v.stage === 'transcribing'
  const r = v.resolution
  const providerLine = r.active === 'server' ? `Server transcription${r.engine ? ` · ${r.engine}` : ''}` : r.active === 'browser' ? 'Browser speech' : 'No speech engine'
  const state = stateBadge(v)
  const saved = v.stage === 'saved' && v.saved

  const assistant = v.assistantSaid && v.stage !== 'saved' && (
    <AssistantPanel said={v.assistantSaid} lang={v.assistantLang} id={v.heard?.id ?? 'reply'} rate={settings.voiceRate} voiceUris={settings.voiceUris} autoSpeak={settings.speakReplies} />
  )

  /* ---- the recorder: language, microphone, state, and the typed alternative ---- */
  const recorder = (
    <Card className="overflow-hidden !p-0">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
        <span className="flex items-center gap-2.5"><IconTile><Mic size={17} /></IconTile><span className="t-heading">Tell me about the job</span></span>
        <Badge tone={state.tone} dot>{state.label}</Badge>
      </div>
      <div className="space-y-5 p-4 sm:p-5">
        <LanguagePicker
          value={settings.language}
          onChange={(language) => settings.update({ language })}
          disabled={v.stage === 'listening' || busy}
          autoAvailable={!!settings.server?.server_transcription_available}
        />
        <MicPanel
          stage={v.stage} micActive={v.micActive} language={settings.language} interim={v.interim}
          elapsedMs={v.elapsedMs} level={v.level} resolution={r} hasError={!!v.error}
          onStart={v.startListening} onStop={v.stopListening} onCancel={v.cancelListening}
        />
        <div>
          <p className="t-small flex items-start justify-center gap-1.5 text-center text-ink-soft" data-testid="provider-line">
            <Radio size={12} className="mt-1 shrink-0" aria-hidden /> <span>{providerLine}{r.active === 'none' ? '' : r.active === 'server' ? ` · ${r.where ?? 'audio is uploaded to this app’s server'}` : ' · audio goes to your browser’s speech service'}</span></p>
          {r.languageNote && <p className="t-small mt-1 text-center text-wait">{r.languageNote}</p>}
          {r.active === 'none' && <p className="mt-2 text-center text-sm font-medium text-wait">Speech recognition is not available in this browser - use the text box below.</p>}
        </div>
      </div>

      <div className="border-t border-line bg-panel-2/40 px-4 py-4 sm:px-5">
        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Keyboard size={15} aria-hidden /> Type instead</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); v.submitText(text); setText('') }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Type what you would have said"
            placeholder={v.draft ? 'e.g. "haan sahi hai" or "oil change bhi add kar do"' : 'e.g. Activa GJ 05 AB 1234 brake problem'}
            className={inputClass}
            disabled={busy}
          />
          <Button type="submit" disabled={!text.trim() || busy} aria-label="Send text"><Send size={16} /></Button>
        </form>
        <details className="mt-2 text-sm text-ink-soft">
          <summary className="cursor-pointer font-medium">Things you can say</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">{HINTS.map((h) => <li key={h}>{h}</li>)}</ul>
        </details>
      </div>
    </Card>
  )

  /* ---- everything that follows the recording: notices, transcript, job, read-back ---- */
  const results = (
    <div className="min-w-0 space-y-4">
      {v.wasRestored && v.stage === 'confirming' && !v.transcript && (
        <Notice tone="info">Restored your unsaved draft from before the page was refreshed. Nothing has been saved yet.</Notice>
      )}

      {v.error && (
        <Notice
          onDismiss={v.dismissError}
          action={
            <>
              {v.hasAudio && (v.error.kind === 'server-speech' || v.error.kind === 'backend') && <Button variant="secondary" size="sm" onClick={() => v.retryTranscription()}>Retry transcription</Button>}
              {(v.error.kind === 'no-speech' || v.error.kind === 'unknown' || v.error.kind === 'speech-network' || v.error.kind === 'too-long') && <Button variant="secondary" size="sm" onClick={v.startListening}>{v.error.kind === 'too-long' ? 'Record again' : 'Try again'}</Button>}
              {v.error.kind === 'extraction' && <Button variant="secondary" size="sm" onClick={v.retryLast}>Retry reading</Button>}
              {(v.error.kind === 'backend' || v.error.kind === 'offline') && !v.hasAudio && (
                <Button variant="secondary" size="sm" onClick={v.draft && v.canConfirm && v.stage !== 'processing' ? v.confirmByTap : v.retryLast}>Retry</Button>
              )}
              {(v.error.kind === 'server-speech' || v.error.kind === 'speech-language') && <span className="text-xs">You can also type the job instead.</span>}
            </>
          }
        >{v.error.message}</Notice>
      )}

      {v.conflict && (
        <Notice
          tone="warn"
          action={
            <>
              <Button variant="secondary" size="sm" disabled={busy} onClick={v.startNewFromConflict}>Start a new job from this</Button>
              <Button variant="secondary" size="sm" onClick={v.keepCurrentJob}>Keep the current job</Button>
            </>
          }
        >
          I heard a <b>different vehicle number</b> (<span className="plate">{formatRegistration(v.conflict.heardNumber)}</span>) with new work, but the open job is for{' '}
          <span className="plate">{formatRegistration(v.draft?.vehicle_number)}</span>. Nothing was changed. Which do you mean?
        </Notice>
      )}

      {v.remembered.length > 0 && (
        <Notice tone="ok" onDismiss={v.dismissRemembered}>
          <p className="font-semibold">Remembered for next time</p>
          <ul className="mt-1 space-y-1 font-normal">
            {v.remembered.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2">
                <span>“{m.original}” → “{m.corrected}”</span>
                <button className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold underline hover:bg-black/5" onClick={() => v.undoRemembered(m.id)}><Undo2 size={12} aria-hidden /> Undo</button>
              </li>
            ))}
          </ul>
          <p className="t-small mt-1 font-normal">Kept on this device only. It suggests the same fix next time and never changes a transcript by itself. Manage it under Workshop Vocabulary.</p>
        </Notice>
      )}

      {!v.heard && !v.draft && !v.error && (
        <Card className="bg-panel/70">
          <h2 className="t-label mb-3 flex items-center gap-1.5 text-ink-soft"><ClipboardCheck size={14} aria-hidden /> How it works</h2>
          <ol className="grid gap-3 sm:grid-cols-2">
            {HOW.map((h, i) => (
              <li key={h.title} className="flex gap-3">
                <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-bold text-brand">{i + 1}</span>
                <span className="text-sm"><b className="block font-semibold">{h.title}</b><span className="text-ink-soft">{h.text}</span></span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {v.heard && (
        <TranscriptCard
          heard={v.heard} jobTranscript={v.transcript} used={v.usedText} hasAudio={v.hasAudio} busy={busy}
          onAccept={v.acceptCorrections} onEdit={v.editTranscript} onRetryLanguage={(l) => { settings.update({ language: l }); v.retryInLanguage(l) }}
        />
      )}

      {v.draft ? (
        <JobPreview
          draft={v.draft} issues={v.issues} canConfirm={v.canConfirm} language={lang} busy={busy}
          onConfirm={v.confirmByTap} onDiscard={v.discard} onEdit={(patch) => void v.editDraft(patch)}
          plateCheck={v.plateCheck} onAcknowledgePlate={v.acknowledgePlate} readback={assistant ? <div className="mt-5">{assistant}</div> : undefined}
        />
      ) : (
        assistant
      )}
    </div>
  )

  return (
    <div className="page">
      <PageHeader title="Speak a job" subtitle="Say the vehicle number and the work. I read it back; nothing is saved until you confirm." />
      <div className="mb-5 rounded-2xl border border-line bg-panel px-4 py-3 shadow-card sm:px-5">
        <Stepper steps={STEPS} current={stepFor(v)} ariaLabel="Job progress" />
      </div>

      {saved && v.saved ? (
        <div className="mx-auto max-w-2xl">
          <Card className="rise overflow-hidden border-ok/40 text-center !p-0">
            <div className="bg-ok-soft px-6 py-6">
              <CheckCircle2 className="mx-auto text-ok" size={52} />
              <h2 className="t-title mt-2">Job {v.saved.job_number} saved</h2>
              <p className="mt-1 text-sm text-ink-soft">{v.saved.vehicle_model ?? 'Vehicle'} · <span className="plate font-semibold text-ink">{formatRegistration(v.saved.vehicle_number)}</span></p>
            </div>
            <div className="p-5">
              {v.assistantSaid && <div className="mx-auto max-w-xl text-left"><AssistantPanel said={v.assistantSaid} lang={v.assistantLang} id={`saved-${v.saved.id}`} rate={settings.voiceRate} voiceUris={settings.voiceUris} autoSpeak={settings.speakReplies} /></div>}
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Link to={`/jobs/${v.saved.id}`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand px-5 text-sm font-semibold text-on-brand shadow-card transition hover:bg-brand-dark">Open job &amp; add parts</Link>
                <Button variant="secondary" onClick={v.discard}>Speak another job</Button>
              </div>
            </div>
          </Card>
        </div>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[26rem_minmax(0,1fr)]">
          <div className="xl:sticky xl:top-6">{recorder}</div>
          {results}
        </div>
      )}
    </div>
  )
}
