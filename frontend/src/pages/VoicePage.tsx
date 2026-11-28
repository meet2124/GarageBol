import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Keyboard, MessageSquareQuote, Send, Volume2 } from 'lucide-react'
import { JobPreview } from '../components/jobs/JobPreview'
import { Button, Card, Notice, PageHeader } from '../components/layout/ui'
import { LanguagePicker, MicPanel } from '../components/voice/VoiceControls'
import { useSettings } from '../hooks/useSettings'
import { useVoiceJob } from '../hooks/useVoiceJob'
import { recognitionSupported } from '../services/speech'
import { formatRegistration } from '../utils/format'

const HINTS = [
  'Activa hai, number GJ 05 AB 1234. Brake problem hai aur oil change karna hai.',
  'Aage nahi, peeche ka brake pad.',
  'Oil change bhi add kar do.',
  'Is gaadi mein pichhli baar kya repair hua tha?',
]

export default function VoicePage() {
  const settings = useSettings()
  const v = useVoiceJob(settings)
  const [text, setText] = useState('')
  const supported = recognitionSupported()
  const short = ({ 'en-IN': 'en', 'hi-IN': 'hi', 'gu-IN': 'gu' } as const)[settings.language]
  const busy = v.stage === 'processing' || v.stage === 'saving'

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Speak a job" subtitle="Say the vehicle number and the problem. I will read it back before anything is saved." />

      {v.wasRestored && v.stage === 'confirming' && !v.transcript && (
        <div className="mb-3"><Notice tone="info">Restored your unsaved draft from before the page was refreshed. Nothing has been saved yet.</Notice></div>
      )}

      {v.stage === 'saved' && v.saved ? (
        <Card className="border-green-200 text-center">
          <CheckCircle2 className="mx-auto text-ok" size={48} />
          <h2 className="mt-2 text-xl font-extrabold">Job {v.saved.job_number} saved</h2>
          <p className="mt-1 text-ink-soft">{v.saved.vehicle_model ?? 'Vehicle'} · {formatRegistration(v.saved.vehicle_number)}</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link to={`/jobs/${v.saved.id}`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white">Open job &amp; add parts</Link>
            <Button variant="secondary" onClick={v.discard}>Speak another job</Button>
          </div>
        </Card>
      ) : (
        <Card className="mb-4">
          <div className="mb-4"><LanguagePicker value={settings.language} onChange={(language) => settings.update({ language })} disabled={v.stage === 'listening' || busy} /></div>
          <MicPanel
            stage={v.stage}
            micActive={v.micActive}
            language={settings.language}
            interim={v.interim}
            supported={supported}
            onStart={v.startListening}
            onStop={v.stopListening}
            onCancel={v.cancelListening}
          />
        </Card>
      )}

      {v.error && (
        <div className="mb-4">
          <Notice
            onDismiss={v.dismissError}
            action={v.error.kind === 'no-speech' || v.error.kind === 'unknown' || v.error.kind === 'speech-network'
              ? <Button variant="secondary" className="min-h-10" onClick={v.startListening}>Try again</Button>
              : v.error.kind === 'backend' || v.error.kind === 'offline'
                ? <Button variant="secondary" className="min-h-10" onClick={v.draft && v.canConfirm && v.stage !== 'processing' ? v.confirmByTap : v.retryLast}>Retry</Button>
                : undefined}
          >{v.error.message}</Notice>
        </div>
      )}

      {v.transcript && v.stage !== 'saved' && (
        <Card className="mb-4">
          <h2 className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-soft"><MessageSquareQuote size={16} /> What I heard</h2>
          <p className="text-lg font-semibold" lang={settings.language}>“{v.transcript}”</p>
        </Card>
      )}

      {v.draft && v.stage !== 'saved' && (
        <div className="mb-4 space-y-3">
          {v.assistantSaid && (
            <Card className="bg-brand-soft/60">
              <h2 className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-brand-dark"><Volume2 size={16} /> GarageBol says</h2>
              <p className="font-semibold">{v.assistantSaid[short]}</p>
              {v.voiceNote && <p className="mt-2 text-xs text-wait">{v.voiceNote}</p>}
            </Card>
          )}
          <JobPreview
            draft={v.draft}
            issues={v.issues}
            canConfirm={v.canConfirm}
            language={settings.language}
            busy={busy}
            onConfirm={v.confirmByTap}
            onDiscard={v.discard}
            onEdit={(patch) => void v.editDraft(patch)}
          />
        </div>
      )}

      {!v.draft && v.assistantSaid && v.stage !== 'saved' && (
        <Card className="mb-4 bg-brand-soft/60">
          <h2 className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-brand-dark"><Volume2 size={16} /> GarageBol says</h2>
          <p className="font-semibold">{v.assistantSaid[short]}</p>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-bold"><Keyboard size={16} /> Type instead</h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => { e.preventDefault(); v.submitText(text); setText('') }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Type what you would have said"
            placeholder={v.draft ? 'e.g. "haan sahi hai" or "oil change bhi add kar do"' : 'e.g. Activa GJ 05 AB 1234 brake problem'}
            className="min-h-12 flex-1 rounded-xl border border-line bg-white px-3"
            disabled={busy}
          />
          <Button type="submit" disabled={!text.trim() || busy} aria-label="Send text"><Send size={18} /></Button>
        </form>
        <details className="mt-3 text-sm text-ink-soft">
          <summary className="cursor-pointer font-semibold">Things you can say</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">{HINTS.map((h) => <li key={h}>{h}</li>)}</ul>
        </details>
      </Card>
    </div>
  )
}
