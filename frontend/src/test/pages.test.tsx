import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from '../hooks/useSettings'
import JobsPage from '../pages/JobsPage'
import SettingsPage from '../pages/SettingsPage'
import type { JobSummary } from '../types'

const mocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  speechProviders: vi.fn(),
  garage: vi.fn(async () => ({ name: 'Raju Motors' })),
  priceList: vi.fn(async () => []),
  memory: vi.fn(async () => []),
  vocabulary: vi.fn(async () => null),
}))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: { listJobs: mocks.listJobs, speechProviders: mocks.speechProviders, garage: mocks.garage, priceList: mocks.priceList, memory: mocks.memory, vocabulary: mocks.vocabulary },
}))

const job = (over: Partial<JobSummary>): JobSummary => ({
  id: 1, job_number: 'GB-0001', status: 'confirmed', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa',
  summary: 'Brake pad', created_at: '2026-11-20T10:00:00Z', is_demo: false, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.speechProviders.mockResolvedValue({
    providers: [
      { id: 'browser', label: 'Browser speech (Web Speech API)', kind: 'browser', available: true, reason: 'Runs in Chrome/Edge', runs_on: 'Browser vendor', supports_auto_detect: false, supports_code_switching: 'unknown', server_side: false, languages_claimed: [], tested_languages: [] },
      { id: 'cloud', label: 'Cloud speech (OpenAI-compatible API)', kind: 'cloud', available: false, reason: 'No SPEECH_CLOUD_API_KEY set - optional', runs_on: 'Third-party service', supports_auto_detect: true, supports_code_switching: 'engine-dependent', server_side: true, languages_claimed: [], tested_languages: [] },
    ],
    server_transcription_available: false, languages: [], max_upload_bytes: 1, note: 'Listed languages are not a guarantee.',
  })
})

const wrap = (ui: React.ReactNode) => render(<MemoryRouter><SettingsProvider>{ui}</SettingsProvider></MemoryRouter>)

describe('jobs & history', () => {
  it('shows a loading skeleton, then jobs with Demo clearly distinguished from real records', async () => {
    let resolve!: (v: JobSummary[]) => void
    mocks.listJobs.mockReturnValue(new Promise<JobSummary[]>((r) => { resolve = r }))
    wrap(<JobsPage />)
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
    resolve([job({ id: 1 }), job({ id: 2, job_number: 'GB-0002', vehicle_number: 'GJ01CD9999', is_demo: true })])
    expect(await screen.findByText('GJ 01 CD 9999')).toBeInTheDocument()
    expect(screen.getAllByText('Demo')).toHaveLength(1)
    expect(screen.getByText('GJ 05 AB 1234')).toBeInTheDocument()
  })

  it('shows a useful empty state when a search finds nothing', async () => {
    mocks.listJobs.mockResolvedValue([])
    const user = userEvent.setup()
    wrap(<JobsPage />)
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search jobs'), 'ZZ')
    expect(await screen.findByText('No matching jobs')).toBeInTheDocument()
  })

  it('filters by status through the API', async () => {
    mocks.listJobs.mockResolvedValue([job({})])
    const user = userEvent.setup()
    wrap(<JobsPage />)
    await screen.findByText('GJ 05 AB 1234')
    await user.click(screen.getByRole('button', { name: 'Completed' }))
    await waitFor(() => expect(mocks.listJobs).toHaveBeenLastCalledWith('', 'completed'))
  })

  it('shows an error with the cause when the API is down', async () => {
    mocks.listJobs.mockRejectedValue(new Error('Cannot reach the GarageBol server.'))
    wrap(<JobsPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach')
  })
})

describe('settings', () => {
  it('reports honest provider status, nothing claimed as tested, and the active engine', async () => {
    wrap(<SettingsPage />)
    expect(await screen.findByText(/Cloud speech/)).toBeInTheDocument()
    expect(screen.getByText(/No SPEECH_CLOUD_API_KEY set/)).toBeInTheDocument()
    expect(screen.getAllByText(/Tested languages: none recorded yet/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Active now:/)).toBeInTheDocument()
    expect(screen.getByText(/Advanced & privacy/i)).toBeInTheDocument()
  })

  it('persists theme choice and applies it to the document', async () => {
    const user = userEvent.setup()
    wrap(<SettingsPage />)
    await user.click(await screen.findByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(JSON.parse(localStorage.getItem('garagebol.settings')!).theme).toBe('dark')
    await user.click(screen.getByRole('radio', { name: 'System' }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })
})
