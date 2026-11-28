import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardPage from '../pages/DashboardPage'
import RepairEditorHarness from './RepairEditorHarness'
import { ApiError } from '../services/api'
import userEvent from '@testing-library/user-event'

const mocks = vi.hoisted(() => ({ stats: vi.fn(), listJobs: vi.fn(), garage: vi.fn() }))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: { stats: mocks.stats, listJobs: mocks.listJobs, garage: mocks.garage },
}))

const wrap = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

beforeEach(() => vi.clearAllMocks())

describe('dashboard', () => {
  it('renders garage name, stats and recent jobs from the API', async () => {
    mocks.stats.mockResolvedValue({ confirmed: 2, in_progress: 1, completed: 4, today: 3 })
    mocks.garage.mockResolvedValue({ name: 'Raju Motors' })
    mocks.listJobs.mockResolvedValue([
      { id: 1, job_number: 'GB-0001', status: 'confirmed', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', summary: 'Oil change', created_at: '2026-11-01T10:00:00Z', is_demo: false },
    ])
    wrap(<DashboardPage />)
    expect(await screen.findByText('Raju Motors')).toBeInTheDocument()
    expect(screen.getByText('Speak a new job')).toBeInTheDocument()
    expect(screen.getByText('GJ 05 AB 1234')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
  })

  it('shows a helpful empty state when there are no jobs', async () => {
    mocks.stats.mockResolvedValue({ confirmed: 0, in_progress: 0, completed: 0, today: 0 })
    mocks.garage.mockResolvedValue({ name: 'Sample Garage' })
    mocks.listJobs.mockResolvedValue([])
    wrap(<DashboardPage />)
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument()
  })

  it('shows an error with retry when the backend is down', async () => {
    mocks.stats.mockRejectedValue(new ApiError('network', 'Cannot reach the GarageBol server.'))
    mocks.garage.mockResolvedValue({ name: 'x' })
    mocks.listJobs.mockResolvedValue([])
    wrap(<DashboardPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the GarageBol server.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

describe('repair items editor', () => {
  it('recalculates totals, never invents a missing price, and excludes unpriced lines', async () => {
    const user = userEvent.setup()
    wrap(<RepairEditorHarness />)
    expect(screen.getByText('Subtotal').nextSibling).toHaveTextContent('₹700')
    expect(screen.getByText(/Price needed for: Mystery part/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /increase quantity of engine oil/i }))
    expect(screen.getByText('Subtotal').nextSibling).toHaveTextContent('₹1,050')
    await user.click(screen.getByRole('button', { name: /remove mystery part/i }))
    expect(screen.queryByText(/Price needed for/)).not.toBeInTheDocument()
  })
})
