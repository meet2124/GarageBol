import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from '../hooks/useSettings'
import VoicePage from '../pages/VoicePage'
import { ApiError } from '../services/api'
import { installFakeTts, type FakeTts } from './fakeTts'
import type { DraftJob, InterpretResponse, Job } from '../types'

const mocks = vi.hoisted(() => ({
  interpret: vi.fn(),
  createJob: vi.fn(),
  preview: vi.fn(),
  listen: vi.fn(),
  supported: vi.fn(() => true),
  speak: vi.fn(async () => ({ spoken: true, usedLang: 'hi-IN', fellBack: false })),
}))

vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: { interpret: mocks.interpret, createJob: mocks.createJob, preview: mocks.preview },
}))
vi.mock('../services/speech', async (orig) => ({
  ...(await orig<typeof import('../services/speech')>()),
  listen: mocks.listen,
  recognitionSupported: mocks.supported,
  speak: mocks.speak,
  cancelSpeech: vi.fn(),
}))

const draft: DraftJob = {
  vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', transcript: 'Activa GJ 05 AB 1234 brake problem',
  language: 'hi-IN', status: 'draft', confirmed: false,
  items: [{ key: 'brake_problem', name: 'Brake problem', kind: 'issue', placement: null, quantity: 1, unit_price: null }],
}
const say = { en: 'Activa, number GJ zero-five AB one-two-three-four. Brake problem. Is this correct?', hi: 'हिंदी', gu: 'ગુજરાતી' }
const draftResponse: InterpretResponse = { intent: 'draft', draft, issues: [], can_confirm: true, speak: say, vehicle_number: null }
const savedJob = { id: 7, job_number: 'GB-0007', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', spoken_confirmation: null } as unknown as Job

type Handlers = Parameters<typeof import('../services/speech').listen>[1]
let handlers: Handlers

const setup = () => render(<MemoryRouter><SettingsProvider><VoicePage /></SettingsProvider></MemoryRouter>)

let fake: FakeTts
beforeEach(() => {
  fake = installFakeTts()
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('garagebol.settings', JSON.stringify({ language: 'hi-IN', speakReplies: true, autoListen: false }))
  mocks.supported.mockReturnValue(true)
  mocks.listen.mockImplementation((_lang: string, h: Handlers) => { handlers = h; return { stop: vi.fn(), cancel: vi.fn() } })
})

describe('voice job journey', () => {
  it('shows the mic as listening only after the browser confirms capture, then the transcript and preview', async () => {
    mocks.interpret.mockResolvedValue(draftResponse)
    const user = userEvent.setup()
    setup()

    await user.click(screen.getByRole('button', { name: /start listening/i }))
    expect(screen.getByText('Starting microphone…')).toBeInTheDocument() // not yet "recording"
    handlers.onActive()
    expect(await screen.findByText(/Listening in Hindi/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /stop listening/i })).toBeInTheDocument()

    handlers.onFinal('Activa GJ 05 AB 1234 brake problem')
    expect(await screen.findByText(/“Activa GJ 05 AB 1234 brake problem”/)).toBeInTheDocument()
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
    expect(screen.getByText('GJ 05 AB 1234')).toBeInTheDocument()
    expect(fake.spoken).toHaveLength(1) // the read-back is spoken exactly once, in the answer's own language
    expect(fake.spoken[0]).toMatchObject({ lang: 'hi-IN', text: say.hi })
    expect(mocks.createJob).not.toHaveBeenCalled() // nothing saved without confirmation
  })

  it('saves only after the explicit Confirm tap, with confirmed=true and an idempotency key', async () => {
    mocks.interpret.mockResolvedValue(draftResponse)
    mocks.createJob.mockResolvedValue(savedJob)
    const user = userEvent.setup()
    setup()
    await user.type(screen.getByLabelText(/type what you would have said/i), 'Activa GJ 05 AB 1234 brake problem')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText('Job preview')

    await user.click(screen.getByRole('button', { name: /confirm & save/i }))
    expect(await screen.findByText(/Job GB-0007 saved/)).toBeInTheDocument()
    expect(mocks.createJob).toHaveBeenCalledTimes(1)
    const [requestId, sent] = mocks.createJob.mock.calls[0]
    expect(requestId).toMatch(/.{8,}/)
    expect(sent.confirmed).toBe(true)
    expect(localStorage.getItem('garagebol.draft')).toBeNull() // draft cleared after save
  })

  it('keeps the draft and saves nothing when the mechanic says no', async () => {
    mocks.interpret
      .mockResolvedValueOnce(draftResponse)
      .mockResolvedValueOnce({ ...draftResponse, intent: 'reject', speak: { en: 'Okay, nothing is saved.', hi: 'ठीक', gu: 'બરાબર' } })
    const user = userEvent.setup()
    setup()
    const box = screen.getByLabelText(/type what you would have said/i)
    await user.type(box, 'Activa GJ 05 AB 1234 brake problem')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText('Job preview')
    await user.type(box, 'nahi')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(mocks.interpret.mock.calls[1][0]).toMatchObject({ stage: 'confirming', transcript: 'nahi' })
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(mocks.createJob).not.toHaveBeenCalled()
  })

  it('disables Confirm while the draft has a blocking problem', async () => {
    mocks.interpret.mockResolvedValue({
      ...draftResponse,
      draft: { ...draft, vehicle_number: null },
      can_confirm: false,
      issues: [{ code: 'missing_registration', severity: 'blocking', message: { en: 'I did not catch a vehicle number.', hi: 'x', gu: 'y' } }],
    })
    const user = userEvent.setup()
    setup()
    await user.type(screen.getByLabelText(/type what you would have said/i), 'brake problem')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    expect(await screen.findByText('Missing')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /confirm & save/i })).toBeDisabled()
  })

  it('keeps the draft and offers retry when the backend is unreachable during save', async () => {
    mocks.interpret.mockResolvedValue(draftResponse)
    mocks.createJob.mockRejectedValue(new ApiError('network', 'Cannot reach the GarageBol server. Check your connection; your draft is kept.'))
    const user = userEvent.setup()
    setup()
    await user.type(screen.getByLabelText(/type what you would have said/i), 'x')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /confirm & save/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/draft is kept/i)
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
  })

  it('shows an understandable error when microphone permission is denied, and keeps text input available', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onError('permission', 'Microphone permission was denied. Allow the microphone in the browser address bar.')
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission was denied/i)
    expect(screen.queryByText('Listening…')).not.toBeInTheDocument() // never pretends to record
    expect(screen.getByLabelText(/type what you would have said/i)).toBeEnabled()
  })

  it('explains the fallback when speech recognition is unsupported', () => {
    mocks.supported.mockReturnValue(false)
    setup()
    expect(screen.getByText(/not available in this browser/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /start listening/i })).toBeDisabled()
    expect(screen.getByLabelText(/type what you would have said/i)).toBeEnabled()
  })

  it('restores an unsaved draft after a page refresh', () => {
    localStorage.setItem('garagebol.draft', JSON.stringify({ draft, issues: [], canConfirm: true, requestId: 'restored-request-id' }))
    setup()
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(screen.getByText(/Restored your unsaved draft/)).toBeInTheDocument()
    expect(mocks.createJob).not.toHaveBeenCalled()
  })

  it('reuses the same request id when saving is retried (no duplicate jobs)', async () => {
    mocks.interpret.mockResolvedValue(draftResponse)
    mocks.createJob.mockRejectedValueOnce(new ApiError('network', 'down')).mockResolvedValueOnce(savedJob)
    const user = userEvent.setup()
    setup()
    await user.type(screen.getByLabelText(/type what you would have said/i), 'x')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /confirm & save/i }))
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: /confirm & save/i }))
    await screen.findByText(/Job GB-0007 saved/)
    expect(mocks.createJob.mock.calls[0][0]).toBe(mocks.createJob.mock.calls[1][0])
  })
})
