import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, AudioLines, BookOpen, Building2, CheckCircle2, Languages, MinusCircle, Monitor, Moon, Palette, ShieldCheck, Sparkles, Sun, Tag, Volume2, XCircle } from 'lucide-react'
import { Button, Card, Chip, DemoBadge, IconTile, inputClass, Notice, PageHeader, Toggle } from '../components/layout/ui'
import { LanguagePicker } from '../components/voice/VoiceControls'
import { useSettings } from '../hooks/useSettings'
import { useTts } from '../hooks/useTts'
import { api } from '../services/api'
import { recordingSupported } from '../services/recorder'
import { LANGUAGES, languageInfo, recognitionSupported } from '../services/speech'
import { resolveProvider } from '../services/speechProviders'
import { noVoiceMessage, SERVER_VOICE_URI, tts } from '../services/tts'
import type { Language, PriceItem, ProviderChoice, ThemeChoice } from '../types'
import { rupees } from '../utils/format'

function Capability({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 shrink-0 text-ok" size={16} /> : <XCircle className="mt-0.5 shrink-0 text-bad" size={16} />}
      <span><b className="font-medium">{label}</b>{detail && <span className="text-ink-soft"> - {detail}</span>}</span>
    </li>
  )
}

/** The settings page's own table of contents: id, label and icon of every section, in page order. */
const SECTIONS = [
  { id: 'profile', label: 'Garage profile', icon: Building2 },
  { id: 'language', label: 'Speaking language', icon: Languages },
  { id: 'detection', label: 'Automatic detection', icon: Sparkles },
  { id: 'readback', label: 'Spoken read-back', icon: Volume2 },
  { id: 'voices', label: 'Voice preferences', icon: AudioLines },
  { id: 'vocabulary', label: 'Workshop vocabulary', icon: BookOpen },
  { id: 'prices', label: 'Price list', icon: Tag },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'advanced', label: 'Advanced', icon: ShieldCheck },
] as const
type SectionId = (typeof SECTIONS)[number]['id']

function Section({ id, title, description, children }: { id: SectionId; title: string; description?: string; children: React.ReactNode }) {
  const Icon = SECTIONS.find((s) => s.id === id)!.icon
  return (
    <Card id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6">
      <div className="mb-4 flex items-start gap-3">
        <IconTile><Icon size={17} /></IconTile>
        <div><h2 id={`${id}-title`} className="t-heading">{title}</h2>{description && <p className="t-small mt-0.5 text-ink-soft">{description}</p>}</div>
      </div>
      {children}
    </Card>
  )
}

/** Section index: a sticky list beside the page on wide screens, a scrolling row of links above it on small ones. */
function SectionIndex() {
  const [active, setActive] = useState<SectionId>('profile')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const seen = new Map<string, number>()
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity))
      const first = SECTIONS.find((s) => (seen.get(s.id) ?? Infinity) !== Infinity)
      if (first) setActive(first.id)
    }, { rootMargin: '-10% 0px -70% 0px' })
    SECTIONS.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el) })
    return () => io.disconnect()
  }, [])
  return (
    <nav aria-label="Settings sections" className="min-w-0 lg:sticky lg:top-6">
      <ul className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0 lg:pb-0">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${id}`}
              aria-current={active === id ? 'true' : undefined}
              onClick={() => setActive(id)}
              className={`flex min-h-10 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition duration-150 ${active === id ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-panel-2 hover:text-ink'}`}
            >
              <Icon size={15} aria-hidden /> {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const PROVIDERS: { value: ProviderChoice; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automatic', hint: 'Uses the server speech engine (Sarvam Saaras v4 by default) whenever it is configured; otherwise browser speech.' },
  { value: 'browser', label: 'Browser', hint: 'Live text while you speak. Chrome/Edge only; needs internet in Chrome.' },
  { value: 'server', label: 'Server', hint: 'Records audio and uploads it to this app. Needs a configured engine.' },
]
const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun; hint: string }[] = [
  { value: 'light', label: 'Light', icon: Sun, hint: 'Warm off-white' },
  { value: 'dark', label: 'Dark', icon: Moon, hint: 'Easy on the eyes at night' },
  { value: 'system', label: 'System', icon: Monitor, hint: 'Follows your device' },
]
const VOICE_LANGS: { lang: Language; label: string; sample: string }[] = [
  { lang: 'hi-IN', label: 'Hindi', sample: 'नमस्ते, मैं गैराजबोल हूँ। क्या यह सही है?' },
  { lang: 'gu-IN', label: 'Gujarati', sample: 'નમસ્તે, હું ગેરેજબોલ છું. શું આ બરાબર છે?' },
  { lang: 'en-IN', label: 'English', sample: 'Hello, this is GarageBol. Is everything correct?' },
]

export default function SettingsPage() {
  const s = useSettings()
  const speech = useTts()
  const [garage, setGarage] = useState('')
  const [prices, setPrices] = useState<PriceItem[]>([])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [tested, setTested] = useState<Language | null>(null)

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
  const test = (lang: Language, sample: string) => {
    setTested(lang)
    void tts.speak({ key: `settings-test-${lang}`, text: sample, lang, voiceUri: s.voiceUris[lang], rate: s.voiceRate, force: true })
  }
  const fill = `${Math.round(((s.voiceRate - 0.6) / 0.8) * 100)}%`

  return (
    <div className="page">
      <PageHeader crumbs={[{ label: 'Account' }, { label: 'Settings' }]} title="Settings" subtitle="Make GarageBol work the way your workshop talks." />
      {msg && <div className="mb-4"><Notice tone={msg.tone} onDismiss={() => setMsg(null)}>{msg.text}</Notice></div>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start">
        <SectionIndex />
        <div className="min-w-0 space-y-4">
          <Section id="profile" title="Garage profile" description="The name shown on your dashboard and invoices.">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void wrap(() => api.renameGarage(garage), 'Garage name saved.') }}>
              <input aria-label="Garage name" value={garage} onChange={(e) => setGarage(e.target.value)} className={`${inputClass} flex-1`} />
              <Button type="submit" disabled={!garage.trim()}>Save</Button>
            </form>
          </Section>

          <Section id="language" title="Speaking language" description="Which language you usually speak. Hinglish works best with Hindi.">
            <LanguagePicker value={s.language} onChange={(language) => s.update({ language })} autoAvailable={!!s.server?.server_transcription_available} />
          </Section>

          <Section id="detection" title="Automatic language detection" description="Let GarageBol work out the language for you.">
            <Toggle
              checked={s.language === 'auto'} onChange={(on) => s.update({ language: on ? 'auto' : 'hi-IN' })}
              label="Detect my language automatically"
              description={s.server?.server_transcription_available
                ? 'GarageBol listens first and works out whether you spoke Hindi, Gujarati or English. Turn this off to always use the language chosen above.'
                : 'Needs the speech service, which is not available right now. Pick a language above instead.'}
              disabled={!s.server?.server_transcription_available && s.language !== 'auto'}
            />
          </Section>

          <Section id="readback" title="Spoken read-back" description="GarageBol can read the job back to you so you can check it without looking.">
            <div className="divide-y divide-line">
              <Toggle checked={s.speakReplies} onChange={(v) => s.update({ speakReplies: v })} label="Read the job back aloud automatically" description="After it understands you, GarageBol speaks the job summary once. Off: press Play when you want to hear it." />
              <Toggle checked={s.autoListen} onChange={(v) => s.update({ autoListen: v })} label="Listen again after the read-back (hands-free)" description="When the read-back finishes, the microphone opens so you can just say “yes” or a correction." disabled={!s.speakReplies} />
            </div>
          </Section>

          <Section id="voices" title="Voice preferences" description="How fast GarageBol speaks, and which voice on this device it uses for each language.">
            <div>
              <label htmlFor="voice-rate" className="flex items-center justify-between text-sm font-medium">Voice speed <span className="rounded-md bg-panel-2 px-2 py-0.5 text-xs font-semibold tabular-nums">{s.voiceRate.toFixed(2)}×</span></label>
              <input
                id="voice-rate" type="range" min={0.6} max={1.4} step={0.05} value={s.voiceRate} onChange={(e) => s.update({ voiceRate: Number(e.target.value) })}
                aria-valuetext={`${s.voiceRate.toFixed(2)} times normal speed`} className="slider mt-2 w-full" style={{ '--fill': fill } as React.CSSProperties}
              />
              <div className="t-small flex justify-between text-ink-soft"><span>Slower</span><span>Normal</span><span>Faster</span></div>
            </div>

            <div className="mt-5">
              <h3 className="mb-2 text-sm font-medium">Voices on this device</h3>
              <ul className="space-y-2.5">
                {VOICE_LANGS.map(({ lang, label, sample }) => {
                  const voices = tts.voicesFor(lang)
                  const current = s.voiceUris[lang] ?? ''
                  const problem = tested === lang && speech.lang === lang ? speech.issueMessage : null
                  return (
                    <li key={lang} className="rounded-xl border border-line bg-panel-2/40 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex min-w-24 items-center gap-2 text-sm font-semibold"><span aria-hidden className={`h-2 w-2 rounded-full ${voices.length ? 'bg-ok' : 'bg-wait'}`} />{label}</span>
                        {voices.length ? (
                          <select aria-label={`${label} voice`} value={current} onChange={(e) => s.update({ voiceUris: { ...s.voiceUris, [lang]: e.target.value } })} className={`${inputClass} !min-h-10 min-w-0 flex-1`}>
                            <option value="">Automatic - best match</option>
                            {voices.map((v) => <option key={v.uri} value={v.uri}>{v.name}</option>)}
                          </select>
                        ) : (
                          <span className="t-small flex-1 font-medium text-wait">No {label} voice installed</span>
                        )}
                        <Button size="sm" variant="secondary" disabled={!tts.supported() || !voices.length} onClick={() => test(lang, sample)}><Volume2 size={14} /> Test</Button>
                      </div>
                      {!voices.length && <p className="t-small mt-2 text-ink-soft">{noVoiceMessage(lang)} {lang === 'gu-IN' ? 'Install a Gujarati voice in your system or browser settings, or ask whoever runs the server to configure the online Gujarati voice (Sarvam Bulbul), to hear Gujarati read-backs.' : ''}</p>}
                      {lang === 'gu-IN' && voices.some((v) => v.uri === SERVER_VOICE_URI) && (
                        <p className="t-small mt-2 text-ink-soft">Gujarati uses Sarvam&apos;s online Gujarati voice. The read-back text (including the vehicle number) is sent from this app&apos;s server to Sarvam to make the audio. Pick a Gujarati voice installed on this device to keep it on the device.</p>
                      )}
                      {problem && <p role="status" className="t-small mt-2 text-wait">{problem}</p>}
                    </li>
                  )
                })}
              </ul>
              {!tts.supported() && <p className="t-small mt-2 text-wait">This browser cannot speak. Read-backs are shown as text.</p>}
            </div>
          </Section>

          <Section id="vocabulary" title="Workshop vocabulary & correction memory" description="Teach GarageBol your parts, services and models, and review the corrections it remembers.">
            <Link to="/vocabulary" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-semibold shadow-card transition hover:bg-panel-2">Open Workshop Vocabulary <ArrowRight size={16} aria-hidden /></Link>
          </Section>

          <Section id="prices" title="Price list" description="Items marked demo are sample prices for demonstration, not market rates. Change them to your own.">
            <div className="overflow-hidden rounded-xl border border-line">
              <div aria-hidden className="t-label hidden grid-cols-[minmax(0,1fr)_6rem_7rem_5.5rem] gap-3 border-b border-line bg-panel-2/70 px-3 py-2 text-ink-soft sm:grid">
                <span>Item</span><span className="text-right">Current</span><span>New price</span><span />
              </div>
              <ul className="divide-y divide-line">
                {prices.map((p) => (
                  <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_6rem_7rem_5.5rem]">
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">{p.name} {p.is_demo && <DemoBadge />}</span>
                    <span className="text-right text-sm font-semibold tabular-nums sm:order-none">{rupees(p.unit_price)}</span>
                    <input aria-label={`New price for ${p.name}`} inputMode="numeric" placeholder="New ₹" value={edits[p.key] ?? ''} onChange={(e) => setEdits({ ...edits, [p.key]: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={`${inputClass} !min-h-10`} />
                    <Button variant="secondary" size="sm" disabled={!edits[p.key]} onClick={() => void savePrice(p)}>Update</Button>
                  </li>
                ))}
              </ul>
            </div>
          </Section>

          <Section id="appearance" title="Appearance" description="Choose how GarageBol looks on this device.">
            <div role="radiogroup" aria-label="Theme" className="grid gap-2 sm:grid-cols-3">
              {THEMES.map(({ value, label, icon: Icon, hint }) => {
                const on = s.theme === value
                return (
                  <button
                    key={value} type="button" role="radio" aria-checked={on} onClick={() => s.update({ theme: value })}
                    className={`flex min-h-16 items-center gap-3 rounded-xl border-2 px-3.5 text-left transition duration-150 ${on ? 'border-brand bg-brand-soft' : 'border-line bg-panel hover:border-faint hover:bg-panel-2'}`}
                  >
                    <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-brand text-on-brand' : 'bg-panel-2 text-ink-soft'}`}><Icon size={17} /></span>
                    <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span><span className="t-small block text-ink-soft" aria-hidden>{hint}</span></span>
                  </button>
                )
              })}
            </div>
          </Section>

          <Section id="advanced" title="Advanced & privacy" description="Technical details. You do not need to change anything here.">
            <details className="rounded-xl bg-panel-2">
              <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Speech engine &amp; this device</summary>
              <div className="space-y-4 border-t border-line px-3 py-3">
                <div>
                  <div role="radiogroup" aria-label="Speech engine" className="mb-2 flex flex-wrap gap-1.5">
                    {PROVIDERS.map((p) => <Chip key={p.value} role="radio" aria-checked={s.provider === p.value} active={s.provider === p.value} onClick={() => s.update({ provider: p.value })}>{p.label}</Chip>)}
                  </div>
                  <p className="t-small mb-2 text-ink-soft">{PROVIDERS.find((p) => p.value === s.provider)?.hint}</p>
                  <p className="mb-3 rounded-lg bg-panel p-3 text-sm"><b>Active now:</b> {res.active === 'none' ? 'none' : res.active === 'server' ? 'Server transcription' : 'Browser speech'} - {res.reason}</p>
                  <ul className="space-y-2">
                    {s.server ? s.server.providers.map((p) => (
                      <li key={p.id} className="flex items-start gap-2 text-sm">
                        {p.available ? <CheckCircle2 className="mt-0.5 shrink-0 text-ok" size={16} /> : <MinusCircle className="mt-0.5 shrink-0 text-ink-soft" size={16} />}
                        <span><b className="font-medium">{p.label}</b> <span className="text-ink-soft">- {p.reason}</span><br /><span className="text-xs text-ink-soft">Audio: {p.runs_on}. Tested languages: {p.tested_languages.length ? p.tested_languages.join(', ') : 'none recorded yet'}.</span></span>
                      </li>
                    )) : <li className="text-sm text-ink-soft">Server provider status unavailable (API not reachable). Browser speech is unaffected.</li>}
                  </ul>
                  {s.server && <p className="t-small mt-2 text-ink-soft">{s.server.note}</p>}
                </div>
                <ul className="space-y-2">
                  <Capability ok={recognitionSupported()} label="Browser speech recognition" detail={recognitionSupported() ? 'available (Chrome/Edge usually send audio to their online service)' : 'not available - use Chrome or Edge, or the server engine'} />
                  <Capability ok={recordingSupported()} label="Audio recording (for server engine)" detail={recordingSupported() ? 'available' : 'not available - needs HTTPS or localhost and a modern browser'} />
                  <Capability ok={tts.supported()} label="Spoken replies" detail={tts.supported() ? undefined : 'not available in this browser'} />
                  {LANGUAGES.slice(0, 3).map((l) => <Capability key={l.code} ok={tts.voicesFor(l.code).length > 0} label={`${languageInfo(l.code).label} voice`} detail={tts.voicesFor(l.code)[0]?.name ?? 'none installed - this language is not spoken (text only)'} />)}
                </ul>
              </div>
            </details>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
              <li>Jobs are stored in this app&apos;s own SQLite database (a Docker volume on your machine). Nothing is sent to a GarageBol cloud.</li>
              <li><b>Browser speech:</b> Chrome and Edge send your voice to their vendor&apos;s online recognizer. <b>Server engine:</b> audio is uploaded to this app&apos;s server and forwarded to the configured speech service (Sarvam AI by default - a third party; the API key stays on the server). Recordings are kept in a temporary file only while being transcribed, then deleted, and are not logged.</li>
              <li><b>Spoken read-back</b> in Hindi and English uses a voice built into your browser or operating system; that text is not sent to GarageBol or Sarvam. <b>Gujarati</b> is the exception: unless you choose a Gujarati voice installed on this device, its read-back text (which includes the vehicle number) is sent from this app&apos;s server to Sarvam to generate the audio; the API key stays on the server and the text is not logged.</li>
              <li>Unsaved drafts are kept in this browser&apos;s local storage so a refresh does not lose them. &quot;Discard draft&quot; clears them.</li>
              <li>Customer names and phone numbers are not collected.</li>
            </ul>
          </Section>
        </div>
      </div>
    </div>
  )
}
