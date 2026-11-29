import { useEffect, useState } from 'react'
import { CheckCircle2, MinusCircle, ShieldCheck, XCircle } from 'lucide-react'
import { Button, Card, Chip, DemoBadge, inputClass, Notice, PageHeader, SectionLabel } from '../components/layout/ui'
import { LanguagePicker } from '../components/voice/VoiceControls'
import { useSettings } from '../hooks/useSettings'
import { api } from '../services/api'
import { recordingSupported } from '../services/recorder'
import { LANGUAGES, languageInfo, recognitionSupported, speak, synthesisSupported, voiceFor } from '../services/speech'
import { resolveProvider } from '../services/speechProviders'
import type { PriceItem, ProviderChoice, ThemeChoice } from '../types'
import { rupees } from '../utils/format'

function Capability({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 shrink-0 text-ok" size={16} /> : <XCircle className="mt-0.5 shrink-0 text-bad" size={16} />}
      <span><b className="font-medium">{label}</b>{detail && <span className="text-ink-soft"> - {detail}</span>}</span>
    </li>
  )
}

const PROVIDERS: { value: ProviderChoice; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automatic', hint: 'Browser speech when available; server engine for Auto language or if the browser has none.' },
  { value: 'browser', label: 'Browser', hint: 'Live text while you speak. Chrome/Edge only; needs internet in Chrome.' },
  { value: 'server', label: 'Server', hint: 'Records audio and uploads it to this app. Needs a configured engine.' },
]
const THEMES: ThemeChoice[] = ['system', 'light', 'dark']

export default function SettingsPage() {
  const s = useSettings()
  const [garage, setGarage] = useState('')
  const [prices, setPrices] = useState<PriceItem[]>([])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    api.garage().then((g) => setGarage(g.name)).catch((e: Error) => setMsg({ tone: 'error', text: e.message }))
    api.priceList().then(setPrices).catch(() => undefined)
  }, [])

  const wrap = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ tone: 'ok', text: ok }) } catch (e) { setMsg({ tone: 'error', text: (e as Error).message }) }
  }
  const savePrice = (p: PriceItem) => wrap(async () => {
    const v = Number(edits[p.key])
    const saved = await api.savePrice({ key: p.key, name: p.name, kind: p.kind, unit_price: v })
    setPrices((list) => list.map((x) => (x.key === p.key ? saved : x)))
    setEdits(({ [p.key]: _drop, ...rest }) => rest)
  }, `${p.name} price updated.`)

  const res = resolveProvider(s.provider, s.language, s.server)
  const testLang = s.language === 'auto' ? 'hi-IN' : s.language

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Settings" subtitle="Language, speech engine, garage details and privacy." />
      {msg && <Notice tone={msg.tone} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}

      <Card>
        <SectionLabel>Speaking language</SectionLabel>
        <p className="mb-3 text-sm text-ink-soft">Hinglish works best with Hindi. Recognition quality depends on the speech engine, your phone and background noise.</p>
        <LanguagePicker value={s.language} onChange={(language) => s.update({ language })} autoAvailable={!!s.server?.server_transcription_available} />
        <div className="mt-4 space-y-1">
          <label className="flex min-h-10 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-4 w-4" checked={s.speakReplies} onChange={(e) => s.update({ speakReplies: e.target.checked })} /> Speak replies aloud</label>
          <label className="flex min-h-10 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-4 w-4" checked={s.autoListen} onChange={(e) => s.update({ autoListen: e.target.checked })} /> Listen automatically after I read back (hands-free)</label>
        </div>
        <Button variant="secondary" className="mt-2" onClick={() => void speak({ en: 'Hello, this is GarageBol.', hi: 'नमस्ते, मैं गैराजबोल हूँ।', gu: 'નમસ્તે, હું ગેરેજબોલ છું.' }, testLang)}>Test voice</Button>
      </Card>

      <Card>
        <SectionLabel>Speech engine</SectionLabel>
        <div role="radiogroup" aria-label="Speech engine" className="mb-2 flex flex-wrap gap-1.5">
          {PROVIDERS.map((p) => <Chip key={p.value} role="radio" aria-checked={s.provider === p.value} active={s.provider === p.value} onClick={() => s.update({ provider: p.value })}>{p.label}</Chip>)}
        </div>
        <p className="mb-3 text-sm text-ink-soft">{PROVIDERS.find((p) => p.value === s.provider)?.hint}</p>
        <p className="mb-3 rounded-lg bg-panel-2 p-3 text-sm"><b>Active now:</b> {res.active === 'none' ? 'none' : res.active === 'server' ? 'Server transcription' : 'Browser speech'} - {res.reason}</p>
        <ul className="space-y-2">
          {s.server ? s.server.providers.map((p) => (
            <li key={p.id} className="flex items-start gap-2 text-sm">
              {p.available ? <CheckCircle2 className="mt-0.5 shrink-0 text-ok" size={16} /> : <MinusCircle className="mt-0.5 shrink-0 text-ink-soft" size={16} />}
              <span><b className="font-medium">{p.label}</b> <span className="text-ink-soft">- {p.reason}</span><br /><span className="text-xs text-ink-soft">Audio: {p.runs_on}. Tested languages: {p.tested_languages.length ? p.tested_languages.join(', ') : 'none recorded yet'}.</span></span>
            </li>
          )) : <li className="text-sm text-ink-soft">Server provider status unavailable (API not reachable). Browser speech is unaffected.</li>}
        </ul>
        {s.server && <p className="mt-2 text-xs text-ink-soft">{s.server.note}</p>}
      </Card>

      <Card>
        <SectionLabel>This device &amp; browser</SectionLabel>
        <ul className="space-y-2">
          <Capability ok={recognitionSupported()} label="Browser speech recognition" detail={recognitionSupported() ? 'available (Chrome/Edge usually send audio to their online service)' : 'not available - use Chrome or Edge, or the server engine'} />
          <Capability ok={recordingSupported()} label="Audio recording (for server engine)" detail={recordingSupported() ? 'available' : 'not available - needs HTTPS or localhost and a modern browser'} />
          <Capability ok={synthesisSupported()} label="Spoken replies" detail={synthesisSupported() ? undefined : 'not available in this browser'} />
          {LANGUAGES.slice(0, 3).map((l) => <Capability key={l.code} ok={!!voiceFor(l.code)} label={`${languageInfo(l.code).label} voice`} detail={voiceFor(l.code) ? voiceFor(l.code)!.name : 'none installed - replies fall back to English'} />)}
        </ul>
      </Card>

      <Card>
        <SectionLabel>Appearance</SectionLabel>
        <div role="radiogroup" aria-label="Theme" className="flex gap-1.5">
          {THEMES.map((t) => <Chip key={t} role="radio" aria-checked={s.theme === t} active={s.theme === t} onClick={() => s.update({ theme: t })}>{t[0].toUpperCase() + t.slice(1)}</Chip>)}
        </div>
      </Card>

      <Card>
        <SectionLabel>Garage profile</SectionLabel>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void wrap(() => api.renameGarage(garage), 'Garage name saved.') }}>
          <input aria-label="Garage name" value={garage} onChange={(e) => setGarage(e.target.value)} className={`${inputClass} flex-1`} />
          <Button type="submit" disabled={!garage.trim()}>Save</Button>
        </form>
      </Card>

      <Card>
        <SectionLabel>Price list</SectionLabel>
        <p className="mb-3 text-sm text-ink-soft">Items marked <b>demo</b> are sample prices for demonstration, not market rates. Change them to your own.</p>
        <ul className="space-y-2">
          {prices.map((p) => (
            <li key={p.key} className="flex flex-wrap items-center gap-2">
              <span className="min-w-32 flex-1 text-sm font-medium">{p.name} {p.is_demo && <DemoBadge />}</span>
              <span className="text-sm text-ink-soft tabular-nums">{rupees(p.unit_price)}</span>
              <input aria-label={`New price for ${p.name}`} inputMode="numeric" placeholder="New ₹" value={edits[p.key] ?? ''} onChange={(e) => setEdits({ ...edits, [p.key]: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={`${inputClass} !min-h-10 !w-24`} />
              <Button variant="secondary" className="min-h-10" disabled={!edits[p.key]} onClick={() => void savePrice(p)}>Update</Button>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionLabel icon={<ShieldCheck size={14} />}>Data &amp; privacy</SectionLabel>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
          <li>Jobs are stored in this app&apos;s own SQLite database (a Docker volume on your machine). Nothing is sent to a GarageBol cloud.</li>
          <li><b>Browser speech:</b> Chrome and Edge send your voice to their vendor&apos;s online recognizer. <b>Server engine:</b> audio is uploaded to this app&apos;s server (and onward only if you configure a cloud engine). Recordings are kept in a temporary file only while being transcribed, then deleted, and are not logged.</li>
          <li>Unsaved drafts are kept in this browser&apos;s local storage so a refresh does not lose them. &quot;Discard draft&quot; clears them.</li>
          <li>Customer names and phone numbers are not collected.</li>
        </ul>
      </Card>
    </div>
  )
}
