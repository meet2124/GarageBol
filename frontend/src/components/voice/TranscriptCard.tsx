import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Clock, Cpu, Languages, MessageSquareQuote, Pencil, RotateCw } from 'lucide-react'
import { LANGUAGES } from '../../services/speech'
import { languageFromDetected, type Heard } from '../../hooks/useVoiceJob'
import type { Correction, LanguageChoice } from '../../types'
import { Badge, Button, Card, Chip, inputClass, SectionLabel } from '../layout/ui'

const PROVIDER_LABEL: Record<string, string> = { browser: 'Browser speech', 'local-whisper': 'Local Whisper (server)', cloud: 'Cloud speech (server)', sarvam: 'Sarvam AI (server)', typed: 'Typed' }
const PROVIDER_SHORT: Record<string, string> = { browser: 'Browser speech', 'local-whisper': 'Whisper', cloud: 'Cloud speech', sarvam: 'Sarvam', typed: 'Typed' }

/** Name a language code WITHOUT falling back to a default: a code we do not offer is shown as the raw code, never as English. */
const describe = (code: string | null | undefined) => {
  if (!code) return null
  const known = languageFromDetected(code) // 'hi', 'hindi' and 'hi-IN' all name Hindi; the RAW code is always shown too
  const l = known ? LANGUAGES.find((x) => x.code === known) : undefined
  return l ? `${l.label} (${code})` : code
}
const shortName = (code: string | null | undefined) => {
  const known = languageFromDetected(code)
  const l = known ? LANGUAGES.find((x) => x.code === known) : undefined
  return l ? l.label.split(' / ')[0].replace(' (India)', '') : code ?? null
}
const describeRequested = (c: LanguageChoice) => (c === 'auto' ? 'Auto-detect' : describe(c))
const kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`)

/**
 * The LATEST utterance exactly as the engine returned it - big and calm. Everything technical (engine, model, language
 * chosen/sent/returned, probability, recording facts, integrity hash) lives in the collapsible Diagnostics section.
 * Text from an earlier recording is shown only with an explicit "previous recording" label. Vocabulary fixes are only
 * *proposed*: accepting one re-runs extraction on the corrected text but the original stays visible.
 */
export function TranscriptCard({ heard, jobTranscript, used, hasAudio, busy, onAccept, onRetryLanguage, onEdit }: {
  heard: Heard
  /** The text the open job was started from (shown for context when `heard` is only a reply). */
  jobTranscript: string
  used: string | null
  hasAudio: boolean
  busy: boolean
  onAccept: (c: Correction[]) => void
  onRetryLanguage: (l: LanguageChoice) => void
  /** Re-run extraction on hand-edited text. The engine's original transcript stays shown. */
  onEdit: (text: string) => void
}) {
  const [retryOpen, setRetryOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const { info, corrections } = heard
  const providerName = info ? PROVIDER_LABEL[info.provider] ?? info.provider : heard.source === 'typed' ? PROVIDER_LABEL.typed : null
  const providerShort = info ? PROVIDER_SHORT[info.provider] ?? info.provider : heard.source === 'typed' ? PROVIDER_SHORT.typed : null
  const reply = heard.role === 'reply'
  const returned = info?.returnedLanguage ?? null
  const mismatch = !!info && info.requestedLanguage !== 'auto' && !!returned && languageFromDetected(returned) !== info.requestedLanguage
  const langChip = info ? shortName(returned ?? (info.requestedLanguage === 'auto' ? null : info.requestedLanguage)) : null
  return (
    <Card className={`rise transition-opacity ${heard.stale ? 'opacity-75' : ''}`} data-testid="heard-card" data-utterance-id={heard.id}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <SectionLabel icon={<MessageSquareQuote size={14} />}>What I heard</SectionLabel>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {langChip && <Badge tone="brand"><Languages size={12} aria-hidden />{langChip}</Badge>}
          {providerShort && <Badge><Cpu size={12} aria-hidden />{providerShort}</Badge>}
        </div>
      </div>

      {heard.stale && (
        <p role="status" className="mb-2 flex items-start gap-1.5 rounded-lg bg-wait-soft p-2 text-sm text-wait">
          <Clock size={15} className="mt-0.5 shrink-0" /> <span>This is from your <b>previous</b> recording. Your new recording has not produced a transcript yet.</span>
        </p>
      )}
      {reply && !heard.stale && (
        <p className="t-small mb-1 font-medium text-ink-soft">Heard while a job was open - treated as a reply to the read-back.</p>
      )}

      <p data-testid="heard-text" className="border-l-4 border-brand/40 pl-4 text-[1.25rem] font-medium leading-snug">“{heard.text}”</p>

      {reply && jobTranscript && <p className="t-small mt-1 text-ink-soft">The open job was started from: “{jobTranscript}”</p>}

      {used && used !== heard.text && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-brand-soft p-2 text-sm text-brand">
          <ArrowRight size={15} className="mt-0.5 shrink-0" /> <span>Extracted from the corrected text: <b>“{used}”</b> (original kept above)</span>
        </p>
      )}

      {corrections.length > 0 && (
        <div className="mt-3 rounded-lg border border-wait/30 bg-wait-soft p-3" aria-label="Proposed corrections">
          <p className="mb-2 text-sm font-semibold text-wait">Possible mis-hearings - nothing is changed unless you accept:</p>
          <ul className="space-y-1.5">
            {corrections.map((c) => (
              <li key={`${c.start}-${c.heard}`} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="line-through opacity-70">{c.heard}</span> <ArrowRight size={14} /> <b>{c.suggestion}</b>
                {c.source === 'memory' && <Badge tone="brand">your saved correction</Badge>}
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" className="mt-2" disabled={busy || heard.stale} onClick={() => onAccept(corrections)}>
            <Check size={15} /> Use suggested wording
          </Button>
        </div>
      )}

      {mismatch && info && (
        <p className="t-small mt-2 text-wait">You selected {describeRequested(info.requestedLanguage)} but the engine reports {describe(returned)}. If the text looks wrong, choose Auto-detect or another language and retry.</p>
      )}
      {info?.warnings.map((w) => <p key={w} className="t-small mt-1 text-wait">{w}</p>)}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3">
        {!reply && (
          <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-brand transition hover:bg-brand-soft" onClick={() => { setEditText(used ?? heard.text); setEditing((v) => !v) }} aria-expanded={editing}>
            <Pencil size={13} aria-hidden /> Edit transcript
          </button>
        )}
        <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-brand hover:underline" onClick={() => setRetryOpen((v) => !v)} aria-expanded={retryOpen}>
          <RotateCw size={13} aria-hidden /> Wrong language? Try another language
        </button>
      </div>
      {editing && (
        <div className="mt-2 space-y-2">
          <textarea aria-label="Edit transcript" rows={3} value={editText} onChange={(e) => setEditText(e.target.value)} className={`${inputClass} py-2`} />
          <p className="t-small text-ink-soft">Re-reading builds a fresh job card from this text; hand edits to the card are replaced. The original is kept above, and the words you change are remembered (you can undo that).</p>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !editText.trim()} onClick={() => { onEdit(editText.trim()); setEditing(false) }}>Re-read this text</Button>
            <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {retryOpen && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip disabled={busy} onClick={() => { setRetryOpen(false); onRetryLanguage('auto') }}>Auto-detect</Chip>
          {LANGUAGES.map((l) => <Chip key={l.code} disabled={busy} onClick={() => { setRetryOpen(false); onRetryLanguage(l.code) }}>{l.native}</Chip>)}
          <p className="t-small w-full text-ink-soft">{hasAudio ? 'Re-sends your saved recording - you do not need to speak again.' : 'Browser speech cannot re-use audio, so you will be asked to speak again.'}</p>
        </div>
      )}

      {info && (
        <details className="group mt-3 rounded-lg bg-panel-2 text-ink-soft">
          <summary className="t-small flex min-h-9 cursor-pointer items-center justify-between gap-2 px-3 font-medium">
            Diagnostics <ChevronDown size={14} className="transition group-open:rotate-180" aria-hidden />
          </summary>
          <div className="t-small space-y-1 border-t border-line px-3 py-2">
            <p className="inline-flex items-center gap-1"><Cpu size={13} aria-hidden /> {providerName}{info.model ? ` · ${info.model}` : ''}{info.mode ? ` · ${info.mode}` : ''}</p>
            <p data-testid="language-line" className="flex items-center gap-1">
              <Languages size={13} aria-hidden /> You chose {describeRequested(info.requestedLanguage)} · engine reported {describe(returned) ?? 'no language'}
            </p>
            {info.languageProbability != null && (
              <p>Language-detection probability {Math.round(info.languageProbability * 100)}% (how sure the engine is about the language - not transcription accuracy)</p>
            )}
            {info.durationMs != null && <p>Transcribed in {(info.durationMs / 1000).toFixed(1)}s</p>}
            <p>Accuracy score: not provided by the engine</p>
            {(info.recording || info.languageSent || info.engineRequestId) && (
              <ul className="list-disc space-y-0.5 pl-5">
                {info.languageSent && <li>language_code sent to the engine: <code>{info.languageSent}</code>{info.languageSent === 'unknown' ? ' (auto-detect)' : ''}</li>}
                {info.recording && (
                  <li>
                    Recording: {info.recording.mimeType}, {kb(info.recording.bytes)}
                    {info.recording.durationMs != null ? `, ${(info.recording.durationMs / 1000).toFixed(1)} s` : ''}
                    {info.recording.sampleRate ? `, capture ${info.recording.sampleRate} Hz` : ''}{info.recording.channels ? ` ${info.recording.channels === 1 ? 'mono' : `${info.recording.channels} ch`}` : ''}
                    {' '}(as reported by the browser; the encoded file&apos;s sample rate is not verified)
                  </li>
                )}
                <li>
                  Upload integrity: {info.integrity === 'verified' ? 'verified - the server received and forwarded byte-identical audio (SHA-256 match)' : 'not verified'}
                  {info.recording?.sha256 ? <> · SHA-256 <code data-testid="audio-sha">{info.recording.sha256.slice(0, 16)}…</code></> : null}
                </li>
                {info.engineRequestId && <li>Engine request id: <code>{info.engineRequestId}</code></li>}
              </ul>
            )}
          </div>
        </details>
      )}
    </Card>
  )
}
