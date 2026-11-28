import { useEffect, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { Button, Card, Notice, PageHeader } from '../components/layout/ui'
import { LanguagePicker } from '../components/voice/VoiceControls'
import { useSettings } from '../hooks/useSettings'
import { api } from '../services/api'
import { LANGUAGES, recognitionSupported, speak, synthesisSupported, voiceFor } from '../services/speech'
import type { PriceItem } from '../types'
import { rupees } from '../utils/format'

function Capability({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 shrink-0 text-ok" size={18} /> : <XCircle className="mt-0.5 shrink-0 text-bad" size={18} />}
      <span><b>{label}</b>{detail && <span className="text-ink-soft"> - {detail}</span>}</span>
    </li>
  )
}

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

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Settings" subtitle="Language, voice and garage details." />
      {msg && <Notice tone={msg.tone} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}

      <Card>
        <h2 className="mb-1 text-lg font-bold">Speaking language</h2>
        <p className="mb-3 text-sm text-ink-soft">Hinglish works best with Hindi. Recognition quality depends on your browser and phone.</p>
        <LanguagePicker value={s.language} onChange={(language) => s.update({ language })} />
        <div className="mt-4 space-y-2">
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5" checked={s.speakReplies} onChange={(e) => s.update({ speakReplies: e.target.checked })} /> Speak replies aloud</label>
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5" checked={s.autoListen} onChange={(e) => s.update({ autoListen: e.target.checked })} /> Listen automatically after I read back (hands-free)</label>
        </div>
        <Button variant="secondary" className="mt-3" onClick={() => void speak({ en: 'Hello, this is GarageBol.', hi: 'नमस्ते, मैं गैराजबोल हूँ।', gu: 'નમસ્તે, હું ગેરેજબોલ છું.' }, s.language)}>Test voice</Button>
      </Card>

      <Card>
        <h2 className="mb-2 text-lg font-bold">This device &amp; browser</h2>
        <ul className="space-y-2">
          <Capability ok={recognitionSupported()} label="Speech recognition" detail={recognitionSupported() ? 'available (Chrome/Edge usually send audio to their online service)' : 'not available - use Chrome or Edge, or type jobs'} />
          <Capability ok={synthesisSupported()} label="Spoken replies" detail={synthesisSupported() ? undefined : 'not available in this browser'} />
          {LANGUAGES.map((l) => <Capability key={l.code} ok={!!voiceFor(l.code)} label={`${l.label} voice`} detail={voiceFor(l.code) ? voiceFor(l.code)!.name : 'none installed - replies fall back to English'} />)}
        </ul>
      </Card>

      <Card>
        <h2 className="mb-2 text-lg font-bold">Garage</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void wrap(() => api.renameGarage(garage), 'Garage name saved.') }}>
          <input aria-label="Garage name" value={garage} onChange={(e) => setGarage(e.target.value)} className="min-h-12 flex-1 rounded-xl border border-line px-3" />
          <Button type="submit" disabled={!garage.trim()}>Save</Button>
        </form>
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-bold">Price list</h2>
        <p className="mb-3 text-sm text-ink-soft">Items marked <b>demo</b> are sample prices for demonstration, not market rates. Change them to your own.</p>
        <ul className="space-y-2">
          {prices.map((p) => (
            <li key={p.key} className="flex flex-wrap items-center gap-2">
              <span className="min-w-32 flex-1 font-semibold">{p.name} {p.is_demo && <span className="rounded-full bg-wait-soft px-2 py-0.5 text-xs font-bold text-wait">demo</span>}</span>
              <span className="text-sm text-ink-soft">{rupees(p.unit_price)}</span>
              <input aria-label={`New price for ${p.name}`} inputMode="numeric" placeholder="New ₹" value={edits[p.key] ?? ''} onChange={(e) => setEdits({ ...edits, [p.key]: e.target.value.replace(/\D/g, '').slice(0, 7) })} className="min-h-10 w-24 rounded-lg border border-line px-2" />
              <Button variant="secondary" className="min-h-10" disabled={!edits[p.key]} onClick={() => void savePrice(p)}>Update</Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
