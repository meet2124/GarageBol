import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Keyboard, Radio, Send, Volume2 } from 'lucide-react'
import { JobPreview } from '../components/jobs/JobPreview'
import { Button, Card, inputClass, Notice, PageHeader, SectionLabel } from '../components/layout/ui'
import { LanguagePicker, MicPanel } from '../components/voice/VoiceControls'
import { TranscriptCard } from '../components/voice/TranscriptCard'
import { useSettings } from '../hooks/useSettings'
import { useVoiceJob } from '../hooks/useVoiceJob'
import { languageInfo } from '../services/speech'
import { formatRegistration } from '../utils/format'

const HINTS = [
  'Activa hai, number GJ 05 AB 1234. Front brake problem hai aur engine oil change karna hai.',
  'Nahi, front nahi, rear brake.',
  'Oil change bhi add karo.',
  'Air filter remove kar do.',
  'Is gaadi mein pichhli baar kya repair hua tha?',
]

export default function VoicePage() {
  const settings = useSettings()
  const v = useVoiceJob(settings)
  const [text, setText] = useState('')
  const lang = settings.language === 'auto' ? 'hi-IN' : settings.language
  const short = languageInfo(lang).short
  const busy = v.stage === 'processing' || v.stage === 'saving' || v.stage === 'transcribing'
  const r = v.resolution
  const providerLine = r.active === 'server' ? 'Server transcription' : r.active === 'browser' ? 'Browser speech' : 'No speech engine'

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Speak a job" subtitle="Say the vehicle number and the work. I read it back; nothing is saved until you confirm." />

      {v.wasRestored && v.stage === 'confirming' && !v.transcript && (
        <div className="mb-3"><Notice tone="info">Restored your unsaved draft from before the page was refreshed. Nothing has been saved yet.</Notice></div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="space-y-4 lg:sticky lg:top-6">
          {v.stage === 'saved' && v.saved ? (
            <Card className="rise border-ok/40 text-center">
              <CheckCircle2 className="mx-auto text-ok" size={44} />
              <h2 className="mt-2 text-lg font-semibold">Job {v.saved.job_number} saved</h2>
              <p className="mt-1 text-sm text-ink-soft">{v.saved.vehicle_model ?? 'Vehicle'} · <span className="plate">{formatRegistration(v.saved.vehicle_number)}</span></p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Link to={`/jobs/${v.saved.id}`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand px-5 text-sm font-semibold text-white">Open job &amp; add parts</Link>
                <Button variant="secondary" onClick={v.discard}>Speak another job</Button>
              </div>
            </Card>
          ) : (
            <Card>
              <div className="mb-4">
                <LanguagePicker
                  value={settings.language}
                  onChange={(language) => settings.update({ language })}
                  disabled={v.stage === 'listening' || busy}
                  autoAvailable={!!settings.server?.server_transcription_available}
                />
              </div>
              <MicPanel
                stage={v.stage} micActive={v.micActive} language={settings.language} interim={v.interim}
                elapsedMs={v.elapsedMs} level={v.level} resolution={r}
                onStart={v.startListening} onStop={v.stopListening} onCancel={v.cancelListening}
              />
              <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-xs text-ink-soft" data-testid="provider-line">
                <Radio size={12} className="shrink-0" /> <span>{providerLine}{r.active === 'none' ? '' : r.active === 'server' ? ' · audio is uploaded to this app’s server' : ' · audio goes to your browser’s speech service'}</span></p>
              {r.languageNote && <p className="mt-1 text-center text-xs text-wait">{r.languageNote}</p>}
              {r.active === 'none' && <p className="mt-2 text-center text-sm font-medium text-wait">Speech recognition is not available in this browser - use the text box below.</p>}
            </Card>
          )}

          <Card>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Keyboard size={15} /> Type instead</h2>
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
            <details className="mt-3 text-sm text-ink-soft">
              <summary className="cursor-pointer font-medium">Things you can say</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">{HINTS.map((h) => <li key={h}>{h}</li>)}</ul>
            </details>
          </Card>
        </div>

        <div className="space-y-4">
          {v.error && (
            <Notice
              onDismiss={v.dismissError}
              action={
                <>
                  {v.hasAudio && (v.error.kind === 'server-speech' || v.error.kind === 'backend') && <Button variant="secondary" className="min-h-9" onClick={() => v.retryTranscription()}>Retry transcription</Button>}
                  {(v.error.kind === 'no-speech' || v.error.kind === 'unknown' || v.error.kind === 'speech-network') && <Button variant="secondary" className="min-h-9" onClick={v.startListening}>Try again</Button>}
                  {(v.error.kind === 'backend' || v.error.kind === 'offline') && !v.hasAudio && (
                    <Button variant="secondary" className="min-h-9" onClick={v.draft && v.canConfirm && v.stage !== 'processing' ? v.confirmByTap : v.retryLast}>Retry</Button>
                  )}
                  {(v.error.kind === 'server-speech' || v.error.kind === 'speech-language') && <span className="text-xs">You can also type the job on the left.</span>}
                </>
              }
            >{v.error.message}</Notice>
          )}

          {!v.transcript && !v.draft && !v.error && v.stage !== 'saved' && (
            <Card className="border-dashed text-sm text-ink-soft">
              <SectionLabel>How it works</SectionLabel>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Pick a language and tap the microphone.</li>
                <li>Speak the number and the work. Mixing languages is fine.</li>
                <li>Check what I heard and the highlighted fields.</li>
                <li>Say or tap <b>confirm</b> - only then is the job saved.</li>
              </ol>
            </Card>
          )}

          {v.transcript && v.stage !== 'saved' && (
            <TranscriptCard
              original={v.transcript} used={v.usedText} info={v.info} corrections={v.corrections} hasAudio={v.hasAudio} busy={busy}
              onAccept={v.acceptCorrections} onRetryLanguage={(l) => { settings.update({ language: l }); v.retryInLanguage(l) }}
            />
          )}

          {v.assistantSaid && v.stage !== 'saved' && (
            <Card className="rise border-brand/30 bg-brand-soft/50">
              <SectionLabel icon={<Volume2 size={14} />}>GarageBol says</SectionLabel>
              <p className="font-medium">{v.assistantSaid[short]}</p>
              {v.voiceNote && <p className="mt-2 text-xs text-wait">{v.voiceNote}</p>}
            </Card>
          )}

          {v.draft && v.stage !== 'saved' && (
            <JobPreview
              draft={v.draft} issues={v.issues} canConfirm={v.canConfirm} language={lang} busy={busy}
              onConfirm={v.confirmByTap} onDiscard={v.discard} onEdit={(patch) => void v.editDraft(patch)}
            />
          )}
        </div>
      </div>
    </div>
  )
}
