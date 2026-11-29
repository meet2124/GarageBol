import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '../components/layout/AppShell'
import { JobCard } from '../components/jobs/JobCard'
import { PageHeader, Tabs, Toggle } from '../components/layout/ui'
import DashboardPage from '../pages/DashboardPage'
import VocabularyPage from '../pages/VocabularyPage'
import type { CustomTerm, JobSummary, MemoryEvent, MemoryRow, VocabularySummary } from '../types'
import { useState } from 'react'

const mocks = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok', speech_provider: 'sarvam' })),
  customTerms: vi.fn(), addTerm: vi.fn(), editTerm: vi.fn(), deleteTerm: vi.fn(),
  memory: vi.fn(), memoryEvents: vi.fn(), setMemoryActive: vi.fn(), forget: vi.fn(), restoreCorrection: vi.fn(), clearMemoryEvents: vi.fn(),
  vocabulary: vi.fn(), stats: vi.fn(), listJobs: vi.fn(), garage: vi.fn(),
}))
vi.mock('../services/api', async (orig) => ({ ...(await orig<typeof import('../services/api')>()), api: { ...mocks } }))

const term = (over: Partial<CustomTerm> = {}): CustomTerm => ({ id: 1, category: 'part', name: 'Kick rod', brand: null, aliases: ['kick road', 'किक रॉड'], active: true, created_at: '', ...over })
const row = (over: Partial<MemoryRow> = {}): MemoryRow => ({ id: 1, original: 'break pad', corrected: 'brake pad', language: 'en-IN', category: 'part', source: 'suggestion', active: true, use_count: 2, created_at: '', last_used_at: '', ...over })
const ev = (over: Partial<MemoryEvent> = {}): MemoryEvent => ({ id: 1, correction_id: 1, action: 'created', original: 'break pad', corrected: 'brake pad', language: 'en-IN', category: 'part', source: 'suggestion', at: '2026-11-20T10:00:00Z', ...over })
const vocab: VocabularySummary = {
  version: 1, source: 'packaged', warnings: [],
  vehicles: [{ brand: 'Honda', model: 'Activa' }, { brand: 'TVS', model: 'Jupiter' }],
  parts: [{ key: 'brake_pad', en: 'Brake pad change', hi: 'ब्रेक पैड', gu: 'બ્રેક પેડ' }, { key: 'spark_plug', en: 'Spark plug', hi: 'स्पार्क प्लग', gu: '' }],
  services: [{ key: 'washing', en: 'Washing', hi: 'वॉशिंग', gu: '' }], complaints: [{ key: 'brake_problem', en: 'Brake problem', hi: '', gu: '' }],
  terms: [{ en: 'silencer', hinglish: 'silencer', hi: 'साइलेंसर', gu: '', category: 'part' }], known_mishearings: 2,
  confusions: [{ heard: 'break pad', meant: 'brake pad', lang: 'en', category: 'part' }, { heard: 'क्लच लेट', meant: 'क्लच प्लेट', lang: 'hi', category: 'part' }],
  keyterm_limits: { max_terms: 50, max_chars: 64 }, keyterms_sent_to_sarvam: ['Kick rod', 'Activa', 'brake'],
}
const job = (over: Partial<JobSummary> = {}): JobSummary => ({ id: 1, job_number: 'GB-0001', status: 'confirmed', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', summary: 'Brake pad', created_at: '2026-11-20T10:00:00Z', is_demo: false, ...over })

const page = () => render(<MemoryRouter><VocabularyPage /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.customTerms.mockResolvedValue([])
  mocks.memory.mockResolvedValue([])
  mocks.memoryEvents.mockResolvedValue([])
  mocks.vocabulary.mockResolvedValue(vocab)
  mocks.garage.mockResolvedValue({ name: 'Raju Motors' })
})

// ===================================================================================================================
describe('navigation', () => {
  const shell = (path = '/vocabulary') => render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route element={<AppShell />}><Route path="vocabulary" element={<VocabularyPage />} /><Route path="*" element={<p>elsewhere</p>} /></Route></Routes>
    </MemoryRouter>,
  )

  it('has exactly the five sections of the brief, in order, with the current page marked', async () => {
    shell()
    const nav = screen.getByRole('navigation', { name: 'Primary' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.textContent?.trim())).toEqual(['Dashboard', 'Speak a Job', 'All Jobs', 'Workshop Vocabulary', 'Settings'])
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/', '/speak', '/jobs', '/vocabulary', '/settings'])
    expect(within(nav).getByRole('link', { name: 'Workshop Vocabulary' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
    expect(screen.queryByText(/customers/i)).not.toBeInTheDocument() // there is no customer data, so there is no Customers section
    await waitFor(() => expect(mocks.health).toHaveBeenCalled())
  })

  it('phones get a compact five-item bottom bar with the microphone raised; desktops get the sidebar', () => {
    shell()
    const mobile = screen.getByRole('navigation', { name: 'Primary (mobile)' })
    expect(mobile.className).toMatch(/md:hidden/)
    expect(mobile.className).toMatch(/grid-cols-5/)
    expect(mobile.className).toMatch(/fixed/)
    const items = within(mobile).getAllByRole('link')
    expect(items).toHaveLength(5)
    expect(items.every((a) => a.className.includes('min-h-16'))).toBe(true) // thumb-sized targets
    expect(within(mobile).getByRole('link', { name: 'Speak' }).querySelector('span')?.className).toMatch(/-mt-6/) // the raised microphone
    const sidebar = screen.getByRole('navigation', { name: 'Primary' }).closest('aside')!
    expect(sidebar.className).toMatch(/hidden/)
    expect(sidebar.className).toMatch(/md:flex/)
    expect(sidebar.className).toMatch(/bg-nav/) // the dark navigation
  })

  it('keyboard users can skip to the content', () => {
    shell()
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main')
    expect(document.getElementById('main')).not.toBeNull()
  })
})

describe('shared UI: breadcrumbs, tabs, switches', () => {
  it('breadcrumbs link the ancestors and mark the current page', () => {
    render(<MemoryRouter><PageHeader title="GB-0005" crumbs={[{ label: 'All jobs', to: '/jobs' }, { label: 'GB-0005' }]} /></MemoryRouter>)
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'All jobs' })).toHaveAttribute('href', '/jobs')
    expect(within(crumbs).getByText('GB-0005')).toHaveAttribute('aria-current', 'page')
  })

  it('tabs are a real tablist: one tab in the tab order, arrow keys move and select', async () => {
    function T() { const [v, setV] = useState<'a' | 'b' | 'c'>('a'); return <><Tabs ariaLabel="Sections" value={v} onChange={setV} tabs={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }, { value: 'c', label: 'Three' }]} /><p>now {v}</p></> }
    const user = userEvent.setup()
    render(<T />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    tabs[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByText('now b')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Two' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(screen.getByText('now c')).toBeInTheDocument() // wraps around
  })

  it('a switch is a labelled role="switch" that toggles', async () => {
    function S() { const [on, setOn] = useState(false); return <Toggle checked={on} onChange={setOn} label="Read aloud" description="Speaks the summary" /> }
    const user = userEvent.setup()
    render(<S />)
    const sw = screen.getByRole('switch', { name: 'Read aloud' })
    expect(sw).not.toBeChecked()
    await user.click(sw)
    expect(sw).toBeChecked()
    await user.click(screen.getByText('Read aloud')) // the label toggles it too
    expect(sw).not.toBeChecked()
  })
})

// ===================================================================================================================
describe('workshop vocabulary page', () => {
  it('opens on "My words" with an empty state, and the three sections are tabs', async () => {
    page()
    expect(screen.getByRole('heading', { level: 1, name: 'Workshop Vocabulary' })).toBeInTheDocument()
    expect(await screen.findByText('No words of your own yet')).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['My words', 'Built-in words', 'Corrections & history'])
    expect(screen.getByRole('tab', { name: 'My words' })).toHaveAttribute('aria-selected', 'true')
  })

  it('adds a word with its spoken variants and shows it', async () => {
    mocks.addTerm.mockResolvedValue(term())
    const user = userEvent.setup()
    page()
    await screen.findByText('No words of your own yet')
    await user.type(screen.getByLabelText('Name'), 'Kick rod')
    await user.type(screen.getByLabelText(/other ways to say it/i), 'kick road, किक रॉड')
    await user.click(screen.getByRole('button', { name: /add word/i }))
    expect(mocks.addTerm).toHaveBeenCalledWith({ category: 'part', name: 'Kick rod', brand: null, aliases: ['kick road', 'किक रॉड'] })
    const list = await screen.findByRole('region', { name: 'My words' })
    expect(list).toHaveTextContent('Kick rod')
    expect(list).toHaveTextContent('किक रॉड')
    expect(screen.getByLabelText('Name')).toHaveValue('') // the form is ready for the next word
  })

  it('a vehicle model also asks for a brand; the category explains itself', async () => {
    mocks.addTerm.mockResolvedValue(term({ id: 2, category: 'vehicle', name: 'Raider', brand: 'TVS', aliases: [] }))
    const user = userEvent.setup()
    page()
    await screen.findByText('No words of your own yet')
    await user.selectOptions(screen.getByLabelText('What kind of word is it?'), 'vehicle')
    expect(screen.getByText(/A bike or scooter model GarageBol should recognise/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'Raider')
    await user.type(screen.getByLabelText(/brand/i), 'TVS')
    await user.click(screen.getByRole('button', { name: /add word/i }))
    expect(mocks.addTerm).toHaveBeenCalledWith({ category: 'vehicle', name: 'Raider', brand: 'TVS', aliases: [] })
    expect(within(await screen.findByRole('region', { name: 'My words' })).getByText('Vehicle model')).toBeInTheDocument() // the badge on the new word
  })

  it('shows the server\'s reason when a word is refused, next to the field, and keeps what was typed', async () => {
    mocks.addTerm.mockRejectedValue(new Error('looks like a vehicle number or phone number - not remembered'))
    const user = userEvent.setup()
    page()
    await screen.findByText('No words of your own yet')
    await user.type(screen.getByLabelText('Name'), 'GJ 05 AB 1234')
    await user.click(screen.getByRole('button', { name: /add word/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('looks like a vehicle number or phone number')
    expect(screen.getByLabelText('Name')).toHaveValue('GJ 05 AB 1234')
  })

  it('edits, switches off and deletes a word (with a confirmation)', async () => {
    mocks.customTerms.mockResolvedValue([term()])
    let server = term() // like the real server: edits accumulate
    mocks.editTerm.mockImplementation(async (_id: number, patch: object) => (server = { ...server, ...patch }))
    mocks.deleteTerm.mockResolvedValue(undefined)
    const user = userEvent.setup()
    page()
    await screen.findByText('Kick rod')

    await user.click(screen.getByRole('button', { name: /edit “Kick rod”/i }))
    const name = within(screen.getByRole('region', { name: 'My words' })).getByLabelText('Name') // the EDIT form's field, not the add form's
    expect(name).toHaveValue('Kick rod')
    await user.clear(name)
    await user.type(name, 'Kick lever')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(mocks.editTerm).toHaveBeenCalledWith(1, { name: 'Kick lever', brand: null, aliases: ['kick road', 'किक रॉड'] })
    expect(await screen.findByText('Kick lever')).toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: /use “Kick lever”/i }))
    expect(mocks.editTerm).toHaveBeenLastCalledWith(1, { active: false })

    await user.click(screen.getByRole('button', { name: /delete “Kick lever”/i }))
    const dialog = screen.getByRole('dialog', { name: 'Delete this word?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(mocks.deleteTerm).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /delete “Kick lever”/i }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(mocks.deleteTerm).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByText('Kick lever')).not.toBeInTheDocument())
  })

  it('the built-in words are searchable in English, Hindi and Gujarati and read-only', async () => {
    const user = userEvent.setup()
    page()
    await user.click(screen.getByRole('tab', { name: 'Built-in words' }))
    expect(await screen.findByText('Honda Activa')).toBeInTheDocument()
    expect(screen.getByText('Washing')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete|edit/i })).not.toBeInTheDocument()
    const search = screen.getByRole('searchbox', { name: 'Search built-in words' })
    await user.type(search, 'ब्रेक')
    expect(screen.getByText('Brake pad change')).toBeInTheDocument()
    expect(screen.queryByText('Honda Activa')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('1 word GarageBol already knows')
    await user.clear(search)
    await user.type(search, 'zzzz')
    expect(screen.getByText('Nothing matches')).toBeInTheDocument()
  })

  it('corrections: listed, switchable, forgettable with confirmation; plain about not training anything', async () => {
    mocks.memory.mockResolvedValue([row()])
    mocks.setMemoryActive.mockResolvedValue(row({ active: false }))
    mocks.forget.mockResolvedValue(undefined)
    const user = userEvent.setup()
    page()
    await user.click(screen.getByRole('tab', { name: 'Corrections & history' }))
    const list = await screen.findByRole('list', { name: 'Saved corrections' })
    expect(list).toHaveTextContent('break pad')
    expect(list).toHaveTextContent('used 2×')
    expect(document.body).toHaveTextContent(/does not train or fine-tune any speech model/i)
    await user.click(screen.getByRole('checkbox', { name: /Use “break pad” → “brake pad”/ }))
    expect(mocks.setMemoryActive).toHaveBeenCalledWith(1, false)
    await user.click(screen.getByRole('button', { name: /Forget “break pad”/ }))
    await user.click(within(screen.getByRole('dialog', { name: 'Forget this correction?' })).getByRole('button', { name: 'Keep it' }))
    expect(mocks.forget).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Forget “break pad”/ }))
    await user.click(screen.getByRole('button', { name: 'Yes, forget it' }))
    expect(mocks.forget).toHaveBeenCalledWith(1)
  })

  it('history lists every change, a forgotten correction can be restored, and the history can be cleared', async () => {
    mocks.memoryEvents.mockResolvedValue([ev({ id: 3, action: 'deleted' }), ev({ id: 2, action: 'disabled' }), ev({ id: 1, action: 'created' })])
    mocks.restoreCorrection.mockResolvedValue(row())
    mocks.clearMemoryEvents.mockResolvedValue(undefined)
    const user = userEvent.setup()
    page()
    await user.click(screen.getByRole('tab', { name: 'Corrections & history' }))
    const history = await screen.findByRole('list', { name: 'Correction history' })
    expect(within(history).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Forgotten'), expect.stringContaining('Switched off'), expect.stringContaining('Remembered'),
    ])
    expect(within(history).getAllByRole('button', { name: /restore/i })).toHaveLength(1) // only a forgotten one can be restored
    await user.click(within(history).getByRole('button', { name: /restore/i }))
    expect(mocks.restoreCorrection).toHaveBeenCalledWith(3)
    await user.click(screen.getByRole('button', { name: 'Clear history' }))
    expect(screen.getByRole('dialog', { name: 'Clear the history?' })).toHaveTextContent('Your saved corrections are not touched')
    await user.click(screen.getByRole('button', { name: 'Yes, clear it' }))
    expect(mocks.clearMemoryEvents).toHaveBeenCalledTimes(1)
  })

  it('shows the built-in suggestions as suggestions only, and keeps the hint list under Advanced', async () => {
    const user = userEvent.setup()
    page()
    await user.click(screen.getByRole('tab', { name: 'Corrections & history' }))
    const suggestions = await screen.findByRole('list', { name: 'Built-in suggestions' })
    expect(suggestions).toHaveTextContent('break pad')
    expect(suggestions).toHaveTextContent('क्लच प्लेट')
    expect(screen.getByText(/only <b>suggestions<\/b>|only suggestions|these are only/i, { exact: false })).toBeDefined()
    const hints = screen.getByTestId('keyterms')
    expect(hints.closest('details')).not.toHaveAttribute('open') // technical detail is collapsed
    expect(hints).toHaveTextContent('Kick rod')
    expect(hints.closest('details')).toHaveTextContent('never vehicle numbers, names or whole sentences')
  })

  it('a server problem is explained and nothing breaks', async () => {
    mocks.customTerms.mockRejectedValue(new Error('Cannot reach the GarageBol server.'))
    page()
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the GarageBol server.')
  })
})

// ===================================================================================================================
describe('responsive structure', () => {
  it('a job is a table row from lg up and a stacked card on phones; compact keeps the card layout in narrow columns', () => {
    const { rerender } = render(<MemoryRouter><JobCard job={job()} /></MemoryRouter>)
    const link = screen.getByRole('link')
    expect(link.className).toMatch(/lg:grid-cols-\[/)
    expect(link.className).toMatch(/grid-cols-\[1fr_auto\]/)
    rerender(<MemoryRouter><JobCard job={job()} compact /></MemoryRouter>)
    expect(screen.getByRole('link').className).not.toMatch(/lg:grid-cols-/)
  })

  it('the dashboard leads with one obvious action and keeps recent jobs in the stacked layout', async () => {
    mocks.stats.mockResolvedValue({ confirmed: 2, in_progress: 1, completed: 4, today: 3, revenue: null, revenue_jobs: 0, revenue_note: 'Prices are still the demonstration list.' })
    mocks.listJobs.mockResolvedValue([job()])
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    const hero = await screen.findByRole('region', { name: 'Welcome' })
    expect(within(hero).getByRole('heading', { level: 1 })).toHaveTextContent('Raju Motors')
    expect(within(hero).getByRole('link', { name: /speak a new job/i })).toHaveAttribute('href', '/speak')
    expect(screen.getByText('GJ 05 AB 1234').closest('a')!.className).not.toMatch(/lg:grid-cols-/)
    expect(screen.getByRole('link', { name: /teach garagebol a word/i })).toHaveAttribute('href', '/vocabulary')
  })
})
