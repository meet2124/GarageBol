import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from '../hooks/useSettings'
import VoicePage from '../pages/VoicePage'
import type { DraftJob, InterpretResponse, Job, ProvidersResponse } from '../types'

// The whole voice page runs for real. Mocked: GarageBol's own API client, MediaRecorder capture and speech synthesis.
const mocks = vi.hoisted(() => ({
  interpret: vi.fn(), preview: vi.fn(), createJob: vi.fn(), corrections: vi.fn(async () => []), speechProviders: vi.fn(),
  record: vi.fn(), listen: vi.fn(), transcribeBlob: vi.fn(),
  recordingSupported: vi.fn(() => true), supported: vi.fn(() => true),
}))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: { interpret: mocks.interpret, preview: mocks.preview, createJob: mocks.createJob, corrections: mocks.corrections, speechProviders: mocks.speechProviders },
}))
vi.mock('../services/recorder', async (orig) => ({
  ...(await orig<typeof import('../services/recorder')>()),
  record: mocks.record, transcribeBlob: mocks.transcribeBlob, recordingSupported: mocks.recordingSupported,
}))
vi.mock('../services/speech', async (orig) => ({
  ...(await orig<typeof import('../services/speech')>()),
  listen: mocks.listen, recognitionSupported: mocks.supported,
  speak: vi.fn(async () => ({ spoken: true, usedLang: 'hi-IN', fellBack: false })), cancelSpeech: vi.fn(),
}))

const base = { kind: 'browser' as const, available: true, reason: 'Runs in Chrome/Edge', runs_on: 'Browser vendor', supports_auto_detect: false, supports_code_switching: 'unknown', server_side: false, languages_claimed: [], tested_languages: [] }
const sarvamInfo = (available: boolean): ProvidersResponse => ({
  providers: [
    { ...base, id: 'browser', label: 'Browser speech (Web Speech API)' },
    {
      ...base, id: 'sarvam', label: 'Sarvam saaras:v4 (server)', kind: 'cloud', available, server_side: true, supports_auto_detect: true,
      reason: available ? 'API key configured.' : 'SARVAM_API_KEY is not set. Add your Sarvam key to the backend environment.',
      runs_on: 'Sarvam AI (third party): audio is uploaded from this app’s server to api.sarvam.ai',
    },
  ],
  server_transcription_available: available, default_provider: 'sarvam', languages: [], max_upload_bytes: 10485760, note: 'Listed languages are not a guarantee.',
})

const draft: DraftJob = {
  vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', transcript: 'x', language: 'hi-IN', status: 'draft', confirmed: false,
  items: [{ key: 'brake_pad', name: 'Brake pad change', kind: 'part', placement: 'front', quantity: 1, unit_price: null }],
}
const say = { en: 'Activa. Front brake pad. Correct?', hi: 'हिंदी', gu: 'ગુજરાતી' }
const draftResponse: InterpretResponse = { intent: 'draft', draft, issues: [], can_confirm: true, speak: say, vehicle_number: null }
const savedJob = { id: 9, job_number: 'GB-0009', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', spoken_confirmation: null } as unknown as Job

type Handlers = Parameters<typeof import('../services/speech').listen>[1] & { onAudio?: (b: Blob, ms?: number) => void }
let handlers: Handlers
const SPOKEN = 'Activa GJ 05 AB 1234 front brake pad change'
const sarvamMeta = { provider: 'sarvam', model: 'saaras:v4', languageProbability: 0.97, detectedLanguage: 'hi-IN', durationMs: 900, warnings: [], corrections: [] }

const setup = (settings: object = {}) => {
  // provider 'auto' is the DEFAULT setting: the server engine is chosen without the mechanic touching anything
  localStorage.setItem('garagebol.settings', JSON.stringify({ language: 'hi-IN', provider: 'auto', speakReplies: false, autoListen: false, ...settings }))
  return render(<MemoryRouter><SettingsProvider><VoicePage /></SettingsProvider></MemoryRouter>)
}
const ready = () => screen.findByText(/Server transcription/)
/** Tap the mic, let the (mocked) recorder report capture, and hand back a transcript the way the real recorder would. */
const speakAndTranscribe = async (user: ReturnType<typeof userEvent.setup>, text = SPOKEN, meta: typeof sarvamMeta = sarvamMeta) => {
  await user.click(screen.getByRole('button', { name: /start listening/i }))
  handlers.onActive()
  handlers.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }), 3000)
  handlers.onFinal(text, meta)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.speechProviders.mockResolvedValue(sarvamInfo(true))
  mocks.recordingSupported.mockReturnValue(true)
  mocks.supported.mockReturnValue(true)
  mocks.interpret.mockResolvedValue(draftResponse)
  mocks.corrections.mockResolvedValue([])
  mocks.record.mockImplementation((_l: string, h: Handlers) => { handlers = h; return { stop: vi.fn(), cancel: vi.fn() } })
  mocks.listen.mockImplementation((_l: string, h: Handlers) => { handlers = h; return { stop: vi.fn(), cancel: vi.fn() } })
})

describe('Sarvam is the default path', () => {
  it('records and uploads (not browser speech) by default, and tells the mechanic where the audio goes', async () => {
    const user = userEvent.setup()
    setup()
    expect(await ready()).toHaveTextContent(/Sarvam saaras:v4/)
    expect(screen.getByTestId('provider-line')).toHaveTextContent(/Sarvam AI \(third party\)/)
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    expect(mocks.record).toHaveBeenCalledTimes(1)
    expect(mocks.listen).not.toHaveBeenCalled()
  })

  it('without an API key it says so, labels the browser fallback and does not pretend Sarvam is active', async () => {
    mocks.speechProviders.mockResolvedValue(sarvamInfo(false))
    setup()
    expect(await screen.findByText(/SARVAM_API_KEY is not set/)).toBeInTheDocument()
    expect(screen.getByText(/Browser speech is being used instead/)).toBeInTheDocument()
    expect(screen.getByTestId('provider-line')).toHaveTextContent(/Browser speech/)
    expect(screen.getByTestId('provider-line')).not.toHaveTextContent(/Sarvam/)
  })
})

describe('record -> upload -> transcript -> draft', () => {
  it('walks through every visible state and never saves on its own', async () => {
    let release: (r: InterpretResponse) => void = () => undefined
    mocks.interpret.mockReturnValue(new Promise<InterpretResponse>((r) => { release = r }))
    const user = userEvent.setup()
    setup()
    await ready()

    await user.click(screen.getByRole('button', { name: /start listening/i }))
    expect(screen.getByText('Starting microphone…')).toBeInTheDocument()
    handlers.onActive()
    expect(await screen.findByText(/Listening in Hindi/)).toBeInTheDocument()
    handlers.onProgress?.(5000, 0.4)
    expect(await screen.findByText(/Recording 0:05 · max 0:28/)).toBeInTheDocument()

    handlers.onUploading?.()
    expect(await screen.findByText('Uploading and transcribing your recording…')).toBeInTheDocument()

    handlers.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }), 5000)
    handlers.onFinal(SPOKEN, sarvamMeta)
    expect(await screen.findByText(/“Activa GJ 05 AB 1234 front brake pad change”/)).toBeInTheDocument() // transcript is prominent
    expect(screen.getByText('Understanding what you said…')).toBeInTheDocument()
    expect(screen.getByText(/Sarvam AI \(server\) · saaras:v4/)).toBeInTheDocument()
    expect(screen.getByText(/Language-detection probability 97% \(how sure the engine is about the language - not transcription accuracy\)/)).toBeInTheDocument()
    expect(screen.getByText(/Accuracy score: not provided/)).toBeInTheDocument()

    release(draftResponse)
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
    expect(screen.getByText('GJ 05 AB 1234')).toBeInTheDocument()
    expect(mocks.interpret.mock.calls[0][0]).toMatchObject({ transcript: SPOKEN, stage: 'idle' }) // extraction got the transcript verbatim
    expect(mocks.createJob).not.toHaveBeenCalled()
  })
})

describe('failures keep the recording and the words', () => {
  it('rate limit: shows the real reason, offers retry of the SAME recording', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }), 3000)
    handlers.onError('server-speech', 'The speech service is rate-limiting requests. Wait a moment and try again.')
    expect(await screen.findByRole('alert')).toHaveTextContent('rate-limiting')
    mocks.transcribeBlob.mockImplementation(async (_b: Blob, _l: string, h: { onFinal: (t: string, m: object) => void }) => h.onFinal(SPOKEN, sarvamMeta))
    await user.click(screen.getByRole('button', { name: /retry transcription/i }))
    expect(mocks.transcribeBlob.mock.calls[0][0]).toBeInstanceOf(Blob)
    expect(mocks.record).toHaveBeenCalledTimes(1) // did not make the mechanic speak again
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
  })

  it('recording over the limit asks to record again instead of offering a pointless retry', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onError('too-long', 'The recording is longer than 30 seconds. Record a shorter message - nothing was uploaded.')
    expect(await screen.findByRole('alert')).toHaveTextContent('30 seconds')
    expect(screen.getByRole('button', { name: /record again/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry transcription/i })).not.toBeInTheDocument()
  })

  it('missing key / invalid key errors are shown verbatim and typing stays available', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onError('server-speech', 'SARVAM_API_KEY is not set. Add your Sarvam key to the backend environment.')
    expect(await screen.findByRole('alert')).toHaveTextContent('SARVAM_API_KEY is not set')
    expect(screen.queryByText(/samajh nahi/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/type what you would have said/i)).toBeEnabled()
  })

  it('when extraction fails the transcript stays on screen, can be retried and can be edited', async () => {
    mocks.interpret.mockRejectedValueOnce(new Error('The server is busy.'))
    const user = userEvent.setup()
    setup()
    await ready()
    await speakAndTranscribe(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(/have your transcript, but could not turn it into a job card/i)
    expect(screen.getByText(/“Activa GJ 05 AB 1234 front brake pad change”/)).toBeInTheDocument() // NOT lost
    expect(screen.queryByText('Job preview')).not.toBeInTheDocument()
    expect(mocks.createJob).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /retry reading/i }))
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
    expect(mocks.interpret).toHaveBeenCalledTimes(2)
    expect(mocks.interpret.mock.calls[1][0].transcript).toBe(SPOKEN)
  })

  it('the transcript is editable: re-reading uses the edited text and keeps the original visible', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await speakAndTranscribe(user, 'Activa GJ 05 AB 1234 break pad change')
    await screen.findByText('Job preview')

    await user.click(screen.getByRole('button', { name: /edit transcript/i }))
    const box = screen.getByRole('textbox', { name: /edit transcript/i })
    await user.clear(box)
    await user.type(box, 'Activa GJ 05 AB 1234 front brake pad change')
    await user.click(screen.getByRole('button', { name: /re-read this text/i }))

    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(mocks.interpret.mock.calls[1][0]).toMatchObject({ transcript: 'Activa GJ 05 AB 1234 front brake pad change', stage: 'idle' })
    expect(await screen.findByText(/Extracted from the corrected text/)).toBeInTheDocument()
    expect(screen.getByText(/“Activa GJ 05 AB 1234 break pad change”/)).toBeInTheDocument() // what the engine said is still shown
  })
})

describe('confirmation and duplicate protection are unchanged', () => {
  it('nothing is saved until Confirm is tapped, then exactly once with confirmed=true and a stable request id', async () => {
    let finish: (j: Job) => void = () => undefined
    mocks.createJob.mockReturnValue(new Promise<Job>((r) => { finish = r }))
    const user = userEvent.setup()
    setup()
    await ready()
    await speakAndTranscribe(user)
    await screen.findByText('Job preview')
    expect(mocks.createJob).not.toHaveBeenCalled() // a transcript + a valid draft is still not a saved job

    const confirm = screen.getByRole('button', { name: /confirm & save/i })
    await user.click(confirm)
    await user.click(confirm) // impatient second tap while the first save is in flight
    await user.click(screen.getByRole('button', { name: /confirm & save/i }))
    expect(mocks.createJob).toHaveBeenCalledTimes(1)
    const [requestId, sent] = mocks.createJob.mock.calls[0]
    expect(requestId).toMatch(/.{8,}/)
    expect(sent.confirmed).toBe(true)

    finish(savedJob)
    expect(await screen.findByText(/Job GB-0009 saved/)).toBeInTheDocument()
    expect(mocks.createJob).toHaveBeenCalledTimes(1)
  })

  it('an unusable draft cannot be confirmed even though a transcript exists', async () => {
    mocks.interpret.mockResolvedValue({ ...draftResponse, can_confirm: false, issues: [{ code: 'missing_registration', severity: 'blocking', message: say }] })
    const user = userEvent.setup()
    setup()
    await ready()
    await speakAndTranscribe(user, 'Activa brake pad change')
    await screen.findByText('Job preview')
    expect(screen.getByRole('button', { name: /confirm & save/i })).toBeDisabled()
    expect(mocks.createJob).not.toHaveBeenCalled()
  })
})
