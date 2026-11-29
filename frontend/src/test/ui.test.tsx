import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Badge, Button, ConfirmDialog, Stepper } from '../components/layout/ui'
import DashboardPage from '../pages/DashboardPage'
import JobsPage from '../pages/JobsPage'
import type { JobSummary, Stats, VocabularySummary } from '../types'

const mocks = vi.hoisted(() => ({
  stats: vi.fn(), listJobs: vi.fn(), garage: vi.fn(), memory: vi.fn(), vocabulary: vi.fn(), setMemoryActive: vi.fn(), forget: vi.fn(),
}))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: { stats: mocks.stats, listJobs: mocks.listJobs, garage: mocks.garage, memory: mocks.memory, vocabulary: mocks.vocabulary, setMemoryActive: mocks.setMemoryActive, forget: mocks.forget },
}))

const job = (over: Partial<JobSummary> = {}): JobSummary => ({
  id: 1, job_number: 'GB-0001', status: 'confirmed', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', summary: 'Brake pad change',
  created_at: '2026-11-20T10:00:00Z', is_demo: false, ...over,
})
const stats = (over: Partial<Stats> = {}): Stats => ({ confirmed: 2, in_progress: 1, completed: 4, today: 3, revenue: null, revenue_jobs: 0, revenue_note: null, ...over })
const vocab: VocabularySummary = {
  version: 1, source: 'packaged', warnings: [], vehicles: [{ brand: 'Honda', model: 'Activa' }], parts: [{ key: 'a', en: 'A', hi: '', gu: '' }], services: [], complaints: [], terms: [],
  known_mishearings: 21, confusions: [], keyterm_limits: { max_terms: 50, max_chars: 64 }, keyterms_sent_to_sarvam: ['Activa', 'brake', 'spark plug'],
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.garage.mockResolvedValue({ name: 'Raju Motors' })
  mocks.vocabulary.mockResolvedValue(vocab)
  mocks.memory.mockResolvedValue([])
})

// ===================================================================================================================
describe('design-system primitives', () => {
  it('a loading button is disabled, announces it is busy and cannot be double-clicked', async () => {
    const onClick = vi.fn()
    render(<Button loading onClick={onClick}>Save</Button>)
    const b = screen.getByRole('button', { name: 'Save' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('aria-busy', 'true')
    await userEvent.setup().click(b)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('buttons come in three sizes with a 44px default touch target', () => {
    render(<><Button size="sm">s</Button><Button>m</Button><Button size="lg">l</Button></>)
    expect(screen.getByRole('button', { name: 's' }).className).toContain('min-h-9')
    expect(screen.getByRole('button', { name: 'm' }).className).toContain('min-h-11')
    expect(screen.getByRole('button', { name: 'l' }).className).toContain('min-h-[52px]')
  })

  it('badges carry a tone and the stepper marks done / current / upcoming steps for assistive tech', () => {
    render(<><Badge tone="ok">Ready</Badge><Stepper ariaLabel="Flow" current={1} steps={[{ key: 'a', label: 'One' }, { key: 'b', label: 'Two' }, { key: 'c', label: 'Three' }]} /></>)
    expect(screen.getByText('Ready').className).toContain('text-ok')
    const items = within(screen.getByRole('list', { name: 'Flow' })).getAllByRole('listitem')
    expect(items.map((li) => li.getAttribute('aria-current'))).toEqual([null, 'step', null])
    expect(items[0].querySelector('svg')).not.toBeNull() // a finished step shows a tick, not its number
    expect(items[2]).toHaveTextContent('3')
  })
})

describe('modal / confirmation dialog', () => {
  function Harness({ onConfirm = () => undefined }: { onConfirm?: () => void }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <ConfirmDialog open={open} title="Delete it?" message="This cannot be undone." confirmLabel="Delete" cancelLabel="Keep" onCancel={() => setOpen(false)} onConfirm={() => { setOpen(false); onConfirm() }} />
      </>
    )
  }

  it('is a labelled modal dialog; focus goes to the safe button, Tab stays inside, and focus returns on close', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Delete it?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus()
    await user.tab()
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toHaveFocus()
    await user.tab() // wraps instead of leaving the dialog
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('clicking the backdrop cancels; only the explicit button confirms', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<Harness onConfirm={onConfirm} />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const dialog = screen.getByRole('dialog')
    await user.pointer({ target: dialog.parentElement!, keys: '[MouseLeft]' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onConfirm).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})

// ===================================================================================================================
describe('dashboard', () => {
  const wrap = () => render(<MemoryRouter><DashboardPage /></MemoryRouter>)

  it('shows real revenue only when the server says it is real, with how it was derived', async () => {
    mocks.stats.mockResolvedValue(stats({ revenue: 12450, revenue_jobs: 3 }))
    mocks.listJobs.mockResolvedValue([job()])
    wrap()
    const section = await screen.findByRole('region', { name: 'Revenue' })
    expect(section).toHaveTextContent('₹12,450')
    expect(section).toHaveTextContent('3 completed, fully priced jobs')
    expect(section).toHaveTextContent('your own prices')
  })

  it('with no real revenue it says why instead of inventing a number', async () => {
    mocks.stats.mockResolvedValue(stats({ revenue: null, revenue_note: 'Prices are still the demonstration list. Set your own prices in Settings and revenue from completed jobs will appear here.' }))
    mocks.listJobs.mockResolvedValue([job()])
    wrap()
    const section = await screen.findByRole('region', { name: 'Revenue' })
    expect(section).toHaveTextContent('Prices are still the demonstration list')
    expect(section).not.toHaveTextContent('₹')
  })

  it('a garage with no jobs gets a clear next step, and zero revenue is never shown as a figure', async () => {
    mocks.stats.mockResolvedValue(stats({ confirmed: 0, in_progress: 0, completed: 0, today: 0, revenue_note: 'No completed, fully priced jobs yet.' }))
    mocks.listJobs.mockResolvedValue([])
    wrap()
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Speak your first job' })).toHaveAttribute('href', '/speak')
    expect(screen.getByRole('region', { name: 'Revenue' })).toHaveTextContent('No completed, fully priced jobs yet.')
  })

  it('labels each headline number with what it counts', async () => {
    mocks.stats.mockResolvedValue(stats())
    mocks.listJobs.mockResolvedValue([job()])
    wrap()
    const overview = await screen.findByRole('region', { name: 'Overview' })
    for (const t of ['Today', 'Pending', 'In progress', 'Completed', 'jobs created today', 'finished jobs']) expect(overview).toHaveTextContent(t)
  })

  it('shows skeletons while loading', async () => {
    mocks.stats.mockReturnValue(new Promise(() => undefined))
    mocks.listJobs.mockReturnValue(new Promise(() => undefined))
    wrap()
    expect(screen.getByLabelText('Loading dashboard')).toHaveAttribute('aria-busy', 'true')
  })
})

// ===================================================================================================================
describe('jobs list', () => {
  const wrap = () => render(<MemoryRouter><JobsPage /></MemoryRouter>)

  it('renders each job ONCE (one responsive layout, not a table plus a card list) and counts them', async () => {
    mocks.listJobs.mockResolvedValue([job(), job({ id: 2, job_number: 'GB-0002', vehicle_number: 'GJ01CD5678', status: 'completed' })])
    wrap()
    expect(await screen.findAllByText('GJ 05 AB 1234')).toHaveLength(1)
    expect(screen.getAllByText('GJ 01 CD 5678')).toHaveLength(1)
    expect(screen.getByText('2 jobs')).toBeInTheDocument()
    expect(within(screen.getByText('GJ 05 AB 1234').closest('a')!).getByText('Confirmed')).toBeInTheDocument() // status badge per row
    expect(within(screen.getByText('GJ 01 CD 5678').closest('a')!).getByText('Completed')).toBeInTheDocument()
  })

  it('every row links to its job and keeps the registration number prominent', async () => {
    mocks.listJobs.mockResolvedValue([job({ id: 5 })])
    wrap()
    const link = (await screen.findByText('GJ 05 AB 1234')).closest('a')!
    expect(link).toHaveAttribute('href', '/jobs/5')
    expect(link).toHaveTextContent('Activa · Brake pad change')
    expect(within(link).getByText('GJ 05 AB 1234').className).toContain('plate')
  })

  it('the search can be cleared with one tap, and the filtered empty state offers to reset', async () => {
    const user = userEvent.setup()
    mocks.listJobs.mockResolvedValue([])
    wrap()
    await screen.findByText('No jobs yet')
    mocks.listJobs.mockClear()
    await user.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'zzz')
    await waitFor(() => expect(mocks.listJobs).toHaveBeenLastCalledWith('zzz', ''))
    expect(await screen.findByText('No matching jobs')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveValue('')
    await waitFor(() => expect(mocks.listJobs).toHaveBeenLastCalledWith('', ''))
  })

  it('status filters are real toggles (aria-pressed) that go through the API', async () => {
    const user = userEvent.setup()
    mocks.listJobs.mockResolvedValue([job()])
    wrap()
    await screen.findByText('GJ 05 AB 1234')
    await user.click(screen.getByRole('button', { name: 'Completed' }))
    expect(screen.getByRole('button', { name: 'Completed' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(mocks.listJobs).toHaveBeenLastCalledWith('', 'completed'))
  })
})
