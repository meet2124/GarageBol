import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Brain, History, Lock, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react'
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, IconButton, IconTile, inputClass, Notice, PageHeader, SectionLabel, Skeleton, Tabs, Toggle } from '../components/layout/ui'
import { api } from '../services/api'
import type { CustomTerm, MemoryEvent, MemoryRow, VocabularySummary } from '../types'
import { formatDateTime } from '../utils/format'

type Tab = 'mine' | 'builtin' | 'corrections'
const CATEGORY_LABEL: Record<CustomTerm['category'], string> = { vehicle: 'Vehicle model', part: 'Part', service: 'Service', complaint: 'Complaint' }
const CATEGORY_HELP: Record<CustomTerm['category'], string> = {
  vehicle: 'A bike or scooter model GarageBol should recognise, e.g. “Raider”.',
  part: 'A part, e.g. “kick rod”. It appears under Requested work.',
  service: 'Work you do, e.g. “chain lubing”. It appears under Requested work.',
  complaint: 'A problem customers report, e.g. “engine garam”. It appears under Complaints.',
}
const ACTION_LABEL: Record<MemoryEvent['action'], string> = {
  created: 'Remembered', enabled: 'Switched on', disabled: 'Switched off', deleted: 'Forgotten', restored: 'Restored', field_edit: 'Edited on a job card',
}
const splitAliases = (s: string) => s.split(/[,\n]/).map((a) => a.trim()).filter(Boolean)

// ------------------------------------------------------------------------------------------------ my terms
function TermForm({ initial, onSubmit, onCancel, submitLabel }: {
  initial?: CustomTerm
  onSubmit: (v: { category: CustomTerm['category']; name: string; brand: string | null; aliases: string[] }) => Promise<string | null>
  onCancel?: () => void
  submitLabel: string
}) {
  const [category, setCategory] = useState<CustomTerm['category']>(initial?.category ?? 'part')
  const [name, setName] = useState(initial?.name ?? '')
  const [brand, setBrand] = useState(initial?.brand ?? '')
  const [aliases, setAliases] = useState((initial?.aliases ?? []).join(', '))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const err = await onSubmit({ category, name, brand: category === 'vehicle' ? brand.trim() || null : null, aliases: splitAliases(aliases) })
    setBusy(false)
    if (err) setError(err)
    else if (!initial) { setName(''); setBrand(''); setAliases('') }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className={`grid items-start gap-3 ${initial ? 'sm:grid-cols-2' : category === 'vehicle' ? 'lg:grid-cols-[10.5rem_minmax(0,1fr)_9rem_minmax(0,1.2fr)_auto]' : 'lg:grid-cols-[10.5rem_minmax(0,1fr)_minmax(0,1.3fr)_auto]'}`}>
      {!initial && (
        <Field label="What kind of word is it?">
          <select value={category} onChange={(e) => setCategory(e.target.value as CustomTerm['category'])} className={inputClass}>
            {(Object.keys(CATEGORY_LABEL) as CustomTerm['category'][]).map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </Field>
      )}
      <Field label="Name" error={error ?? undefined}>
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder={category === 'vehicle' ? 'Raider' : 'Kick rod'} maxLength={60} required />
      </Field>
      {category === 'vehicle' && (
        <Field label="Brand (optional)"><input value={brand} onChange={(e) => setBrand(e.target.value)} className={inputClass} placeholder="TVS" maxLength={40} /></Field>
      )}
      <Field label="Other ways to say it (optional)">
        <input value={aliases} onChange={(e) => setAliases(e.target.value)} className={inputClass} placeholder="किक रॉड, kick road" />
      </Field>
      <div className={`flex gap-2 ${initial ? 'sm:col-span-2' : 'lg:mt-[1.625rem]'}`}>
        <Button type="submit" loading={busy} disabled={!name.trim()}><Plus size={16} /> {submitLabel}</Button>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
      {!initial && <p className="t-small text-ink-soft lg:col-span-full">{CATEGORY_HELP[category]} Separate other ways to say it with commas - Hindi, Gujarati or Hinglish.</p>}
    </form>
  )
}

function MyTerms({ vocabChanged }: { vocabChanged: () => void }) {
  const [terms, setTerms] = useState<CustomTerm[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<CustomTerm | null>(null)
  const load = useCallback(() => { api.customTerms().then(setTerms).catch((e: Error) => { setTerms([]); setError(e.message) }) }, [])
  useEffect(load, [load])

  const add = async (v: { category: CustomTerm['category']; name: string; brand: string | null; aliases: string[] }) => {
    try { const t = await api.addTerm(v); setTerms((cur) => [...(cur ?? []), t]); vocabChanged(); return null } catch (e) { return (e as Error).message }
  }
  const save = async (t: CustomTerm, v: { name: string; brand: string | null; aliases: string[] }) => {
    try { const u = await api.editTerm(t.id, { name: v.name, brand: v.brand, aliases: v.aliases }); setTerms((cur) => cur?.map((x) => (x.id === t.id ? u : x)) ?? cur); setEditing(null); vocabChanged(); return null } catch (e) { return (e as Error).message }
  }
  const toggle = async (t: CustomTerm) => {
    try { const u = await api.editTerm(t.id, { active: !t.active }); setTerms((cur) => cur?.map((x) => (x.id === t.id ? u : x)) ?? cur); vocabChanged() } catch (e) { setError((e as Error).message) }
  }
  const remove = async (t: CustomTerm) => {
    setDeleting(null)
    try { await api.deleteTerm(t.id); setTerms((cur) => cur?.filter((x) => x.id !== t.id) ?? cur); vocabChanged() } catch (e) { setError((e as Error).message) }
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="mb-3 flex items-center gap-3"><IconTile><Plus size={17} /></IconTile><div><h2 className="t-heading">Teach GarageBol a word</h2><p className="t-small text-ink-soft">Recognised when you speak and shown on the job card, where you can still edit or remove it. GarageBol never invents a price for it.</p></div></div>
        <TermForm submitLabel="Add word" onSubmit={add} />
      </Card>

      {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

      <section aria-label="My words">
        <h2 className="t-heading mb-2.5">My words {terms && <span className="t-small font-normal text-ink-soft">({terms.length})</span>}</h2>
        {terms === null ? <div className="space-y-2" aria-busy="true"><Skeleton className="h-16" /><Skeleton className="h-16" /></div> : terms.length === 0 ? (
          <EmptyState icon={<BookOpen size={22} />} title="No words of your own yet">Add the parts, services and models your garage talks about, in any language you speak.</EmptyState>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
            {terms.map((t) => (
              <li key={t.id} className={`relative px-4 py-3.5 sm:px-5 ${t.active ? '' : 'bg-panel-2/40'}`}>
                <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand" />
                {editing === t.id ? (
                  <TermForm initial={t} submitLabel="Save changes" onSubmit={(v) => save(t, v)} onCancel={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <p className={`flex flex-wrap items-center gap-2 font-semibold ${t.active ? '' : 'text-ink-soft'}`}>{t.brand ? `${t.brand} ` : ''}{t.name}<Badge tone="brand">{CATEGORY_LABEL[t.category]}</Badge><Badge tone="ok">Yours</Badge>{!t.active && <Badge>Off</Badge>}</p>
                      {t.aliases.length > 0 && <p className="t-small mt-1 flex flex-wrap gap-1.5 text-ink-soft">{t.aliases.map((a) => <span key={a} className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5">{a}</span>)}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Toggle hideLabel checked={t.active} onChange={() => void toggle(t)} label={`Use “${t.name}”`} />
                      <IconButton label={`Edit “${t.name}”`} onClick={() => setEditing(t.id)}><Pencil size={15} /></IconButton>
                      <IconButton label={`Delete “${t.name}”`} onClick={() => setDeleting(t)}><Trash2 size={15} /></IconButton>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={!!deleting} title="Delete this word?" confirmLabel="Yes, delete" cancelLabel="Keep it"
        message={deleting ? <>“{deleting.name}” will no longer be recognised. Jobs that already contain it are not changed. You can switch it Off instead to keep it for later.</> : null}
        onCancel={() => setDeleting(null)} onConfirm={() => deleting && void remove(deleting)}
      />
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ built-in
function Builtin({ vocab }: { vocab: VocabularySummary | null }) {
  const [q, setQ] = useState('')
  const match = (...s: string[]) => !q.trim() || s.some((x) => x.toLowerCase().includes(q.trim().toLowerCase()))
  const groups = useMemo(() => !vocab ? [] : [
    { title: 'Vehicles', items: vocab.vehicles.filter((v) => match(v.brand, v.model)).map((v) => `${v.brand} ${v.model}`) },
    { title: 'Parts', items: vocab.parts.filter((p) => match(p.en, p.hi, p.gu)).map((p) => p.en) },
    { title: 'Services', items: vocab.services.filter((p) => match(p.en, p.hi, p.gu)).map((p) => p.en) },
    { title: 'Complaints', items: vocab.complaints.filter((p) => match(p.en, p.hi, p.gu)).map((p) => p.en) },
    { title: 'Other workshop words', items: vocab.terms.filter((t) => match(t.en, t.hi, t.gu, t.hinglish)).map((t) => t.en) },
  ], [vocab, q]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!vocab) return <div className="space-y-2" aria-busy="true"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search built-in words" placeholder="Search - e.g. brake, ब्रेक, Activa" className={`${inputClass} pl-10`} />
      </div>
      <p className="t-small flex items-start gap-2 text-ink-soft" role="status"><Lock size={14} className="mt-0.5 shrink-0" aria-hidden /><span>{total} word{total === 1 ? '' : 's'} GarageBol already knows. Hindi and Gujarati spellings are matched too. This list is read-only - add your own on the “My words” tab.</span></p>
      {total === 0 && <EmptyState icon={<Search size={20} />} title="Nothing matches">Try another spelling, or add it as your own word.</EmptyState>}
      {groups.filter((g) => g.items.length).map((g) => (
        <Card key={g.title}>
          <SectionLabel>{g.title} <span className="font-normal normal-case tracking-normal">({g.items.length})</span></SectionLabel>
          <p className="flex flex-wrap gap-1.5">{g.items.map((i) => <span key={i} className="rounded-md bg-panel-2 px-2.5 py-1 text-[13px] text-ink-soft">{i}</span>)}</p>
        </Card>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ corrections + history
function Corrections({ vocab, vocabChanged }: { vocab: VocabularySummary | null; vocabChanged: () => void }) {
  const [rows, setRows] = useState<MemoryRow[] | null>(null)
  const [events, setEvents] = useState<MemoryEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forgetting, setForgetting] = useState<MemoryRow | null>(null)
  const [clearing, setClearing] = useState(false)
  const load = useCallback(() => {
    api.memory().then(setRows).catch((e: Error) => { setRows([]); setError(e.message) })
    api.memoryEvents().then(setEvents).catch(() => setEvents([]))
  }, [])
  useEffect(load, [load])

  const act = async (fn: () => Promise<unknown>) => { try { await fn(); load(); vocabChanged() } catch (e) { setError((e as Error).message) } }

  return (
    <div className="space-y-5">
      {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
      <Card>
        <div className="mb-3 flex items-center gap-3"><IconTile><Brain size={17} /></IconTile><div><h2 className="t-heading">Corrections you made</h2>
          <p className="t-small text-ink-soft">When you fix a transcript or accept a suggestion, GarageBol remembers the <b>phrase</b> and suggests the same fix next time. It stays on this device, never changes a transcript by itself, and does <b>not</b> train or fine-tune any speech model. Vehicle numbers and phone numbers are never remembered.</p></div></div>
        {rows === null ? <div className="space-y-2" aria-busy="true"><Skeleton className="h-14" /><Skeleton className="h-14" /></div> : rows.length === 0 ? (
          <EmptyState icon={<Brain size={20} />} title="Nothing remembered yet">Edit a transcript on the Speak page, or accept a suggested wording, and it will appear here.</EmptyState>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Saved corrections">
            {rows.map((r) => (
              <li key={r.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 ${r.active ? '' : 'opacity-60'}`}>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium"><span className="line-through opacity-70">{r.original}</span><ArrowRight size={14} aria-hidden /><span>{r.corrected}</span></span>
                <span className="flex flex-wrap items-center gap-1.5">{r.language && <Badge>{r.language}</Badge>}<Badge>used {r.use_count}×</Badge></span>
                <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={r.active} onChange={() => void act(() => api.setMemoryActive(r.id, !r.active))} aria-label={`Use “${r.original}” → “${r.corrected}”`} />
                  <span className="text-ink-soft">{r.active ? 'On' : 'Off'}</span>
                </label>
                <IconButton label={`Forget “${r.original}”`} onClick={() => setForgetting(r)}><Trash2 size={15} /></IconButton>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-3"><IconTile tone="neutral"><History size={17} /></IconTile><span><span className="t-heading block">History</span><span className="t-small text-ink-soft">Every change, newest first. A forgotten correction can be restored.</span></span></span>
          {events && events.length > 0 && <Button variant="secondary" size="sm" onClick={() => setClearing(true)}>Clear history</Button>}
        </div>
        {events === null ? <Skeleton className="h-20" /> : events.length === 0 ? <p className="t-small text-ink-soft">No changes yet.</p> : (
          <ul className="divide-y divide-line" aria-label="Correction history">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <Badge tone={e.action === 'deleted' ? 'bad' : e.action === 'created' || e.action === 'restored' ? 'ok' : 'neutral'}>{ACTION_LABEL[e.action]}</Badge>
                <span className="min-w-0 flex-1"><span className="line-through opacity-70">{e.original}</span> → <span className="font-medium">{e.corrected}</span></span>
                <span className="t-small text-ink-soft">{formatDateTime(e.at)}</span>
                {e.action === 'deleted' && <Button size="sm" variant="secondary" onClick={() => void act(() => api.restoreCorrection(e.id))}><RotateCcw size={13} /> Restore</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {vocab && (
        <Card>
          <SectionLabel>Common mis-hearings GarageBol already watches for</SectionLabel>
          <p className="t-small mb-2 text-ink-soft">These are only <b>suggestions</b> - nothing is changed unless you accept it. The Hindi and Gujarati examples are a starting list that has not been measured against real speech.</p>
          <ul className="grid gap-1.5 sm:grid-cols-2" aria-label="Built-in suggestions">
            {vocab.confusions.map((c) => <li key={`${c.heard}-${c.meant}`} className="flex items-center gap-2 text-sm"><span className="line-through opacity-70">{c.heard}</span><ArrowRight size={13} aria-hidden /><span className="font-medium">{c.meant}</span></li>)}
          </ul>
        </Card>
      )}

      {vocab && (
        <details className="rounded-2xl border border-line bg-panel shadow-card">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-sm font-medium"><BookOpen size={15} aria-hidden /> Advanced: words sent to the speech engine as hints</summary>
          <div className="t-small space-y-2 border-t border-line px-4 py-3 text-ink-soft">
            <p>Hints nudge recognition; they cannot force it, and they are never added to a job. At most {vocab.keyterm_limits.max_terms} words of {vocab.keyterm_limits.max_chars} characters. Only plain workshop words are ever sent - never vehicle numbers, names or whole sentences.</p>
            <p className="flex flex-wrap gap-1.5" data-testid="keyterms">{vocab.keyterms_sent_to_sarvam.map((t) => <span key={t} className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-[12px] text-ink">{t}</span>)}</p>
          </div>
        </details>
      )}

      <ConfirmDialog
        open={!!forgetting} title="Forget this correction?" confirmLabel="Yes, forget it" cancelLabel="Keep it"
        message={forgetting ? <>“{forgetting.original}” → “{forgetting.corrected}” will no longer be suggested or used as a hint. You can restore it from the history, or switch it Off instead.</> : null}
        onCancel={() => setForgetting(null)} onConfirm={() => { const f = forgetting; setForgetting(null); if (f) void act(() => api.forget(f.id)) }}
      />
      <ConfirmDialog
        open={clearing} title="Clear the history?" confirmLabel="Yes, clear it" cancelLabel="Keep it"
        message="The list of changes is erased, so forgotten corrections can no longer be restored. Your saved corrections are not touched."
        onCancel={() => setClearing(false)} onConfirm={() => { setClearing(false); void act(() => api.clearMemoryEvents()) }}
      />
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ page
export default function VocabularyPage() {
  const [tab, setTab] = useState<Tab>('mine')
  const [vocab, setVocab] = useState<VocabularySummary | null>(null)
  const refresh = useCallback(() => { api.vocabulary().then(setVocab).catch(() => setVocab(null)) }, [])
  useEffect(refresh, [refresh])
  return (
    <div className="page">
      <PageHeader crumbs={[{ label: 'Workshop' }, { label: 'Workshop Vocabulary' }]} title="Workshop Vocabulary" subtitle="The words GarageBol listens for - parts, services, vehicle models - in Hindi, Gujarati, Hinglish and English." />
      <div className="mb-5">
        <Tabs ariaLabel="Vocabulary sections" value={tab} onChange={setTab} tabs={[{ value: 'mine', label: 'My words' }, { value: 'builtin', label: 'Built-in words' }, { value: 'corrections', label: 'Corrections & history' }]} />
      </div>
      <div role="tabpanel" aria-label={tab === 'mine' ? 'My words' : tab === 'builtin' ? 'Built-in words' : 'Corrections and history'}>
        {tab === 'mine' && <MyTerms vocabChanged={refresh} />}
        {tab === 'builtin' && <Builtin vocab={vocab} />}
        {tab === 'corrections' && <Corrections vocab={vocab} vocabChanged={refresh} />}
      </div>
    </div>
  )
}
