import { useState } from 'react'
import { ArrowRight, Check, Cpu, Languages, MessageSquareQuote, RotateCw } from 'lucide-react'
import { LANGUAGES, languageInfo } from '../../services/speech'
import type { TranscriptInfo } from '../../hooks/useVoiceJob'
import type { Correction, LanguageChoice } from '../../types'
import { Button, Card, Chip, SectionLabel } from '../layout/ui'

const PROVIDER_LABEL: Record<string, string> = { browser: 'Browser speech', 'local-whisper': 'Local Whisper (server)', cloud: 'Cloud speech (server)', typed: 'Typed' }

/**
 * Shows the transcript exactly as the engine returned it. Vocabulary fixes are only *proposed*:
 * accepting one re-runs extraction on the corrected text but the original stays visible.
 */
export function TranscriptCard({ original, used, info, corrections, hasAudio, busy, onAccept, onRetryLanguage }: {
  original: string
  used: string | null
  info: TranscriptInfo | null
  corrections: Correction[]
  hasAudio: boolean
  busy: boolean
  onAccept: (c: Correction[]) => void
  onRetryLanguage: (l: LanguageChoice) => void
}) {
  const [retryOpen, setRetryOpen] = useState(false)
  const providerName = info ? PROVIDER_LABEL[info.provider] ?? info.provider : null
  return (
    <Card className="rise">
      <SectionLabel icon={<MessageSquareQuote size={14} />}>What I heard</SectionLabel>
      <p className="text-lg font-medium leading-snug">“{original}”</p>

      {used && used !== original && (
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
              </li>
            ))}
          </ul>
          <Button variant="secondary" className="mt-2 min-h-9" disabled={busy} onClick={() => onAccept(corrections)}>
            <Check size={15} /> Use suggested wording
          </Button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
        {providerName && <span className="inline-flex items-center gap-1"><Cpu size={13} /> {providerName}</span>}
        {info?.detectedLanguage && <span className="inline-flex items-center gap-1"><Languages size={13} /> Detected: {languageInfo(info.detectedLanguage).label}</span>}
        {info?.durationMs != null && <span>Transcribed in {(info.durationMs / 1000).toFixed(1)}s</span>}
        <span>Accuracy score: not provided by the engine</span>
      </div>
      {info?.warnings.map((w) => <p key={w} className="mt-1 text-xs text-wait">{w}</p>)}

      <div className="mt-3 border-t border-line pt-3">
        <button className="text-sm font-medium text-brand hover:underline" onClick={() => setRetryOpen((v) => !v)} aria-expanded={retryOpen}>
          <RotateCw size={13} className="mr-1 inline" /> Wrong language? Try another language
        </button>
        {retryOpen && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {LANGUAGES.map((l) => <Chip key={l.code} disabled={busy} onClick={() => { setRetryOpen(false); onRetryLanguage(l.code) }}>{l.native}</Chip>)}
            <p className="w-full text-xs text-ink-soft">{hasAudio ? 'Re-sends your saved recording - you do not need to speak again.' : 'Browser speech cannot re-use audio, so you will be asked to speak again.'}</p>
          </div>
        )}
      </div>
    </Card>
  )
}
