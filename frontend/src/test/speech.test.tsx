import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguagePicker } from '../components/voice/VoiceControls'
import { SettingsProvider } from '../hooks/useSettings'
import VoicePage from '../pages/VoicePage'
import { mediaErrorKind } from '../services/recorder'
import { resolveProvider } from '../services/speechProviders'
import type { DraftJob, InterpretResponse, ProvidersResponse } from '../types'

const mocks = vi.hoisted(() => ({
  interpret: vi.fn(),
  preview: vi.fn(),
  createJob: vi.fn(),
  corrections: vi.fn(async () => []),
  parseRegistration: vi.fn(),
  speechProviders: vi.fn(),
  record: vi.fn(),
  transcribeBlob: vi.fn(),
  recordingSupported: vi.fn(() => true),
  supported: vi.fn(() => true),
  listen: vi.fn(),
}))

vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: {
    interpret: mocks.interpret, preview: mocks.preview, createJob: mocks.createJob, corrections: mocks.corrections,
    parseRegistration: mocks.parseRegistration, speechProviders: mocks.speechProviders,
  },
}))
vi.mock('../services/recorder', async (orig) => ({
  ...(await orig<typeof import('../services/recorder')>()),
  record: mocks.record, transcribeBlob: mocks.transcribeBlob, recordingSupported: mocks.recordingSupported,
}))
vi.mock('../services/speech', async (orig) => ({
  ...(await orig<typeof import('../services/speech')>()),
  listen: mocks.listen,
  recognitionSupported: mocks.supported,
  speak: vi.fn(async () => ({ spoken: true, usedLang: 'hi-IN', fellBack: false })),
  cancelSpeech: vi.fn(),
}))

const serverInfo = (available: boolean): ProvidersResponse => ({
  providers: [
    { id: 'browser', label: 'Browser speech (Web Speech API)', kind: 'browser', available: true, reason: 'Runs in Chrome/Edge', runs_on: 'Browser vendor', supports_auto_detect: false, supports_code_switching: 'unknown', server_side: false, languages_claimed: [], tested_languages: [] },
    { id: 'local-whisper', label: 'Local Whisper (faster-whisper)', kind: 'local', available, reason: available ? 'Configured' : 'Not configured', runs_on: 'This server', supports_auto_detect: true, supports_code_switching: 'engine-dependent', server_side: true, languages_claimed: [], tested_languages: [] },
  ],
  server_transcription_available: available, default_provider: 'local-whisper', languages: [], max_upload_bytes: 10485760, note: 'Listed languages are not a guarantee.',
})

const draft: DraftJob = {
  vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', transcript: 'x', language: 'hi-IN', status: 'draft', confirmed: false,
  items: [{ key: 'brake_pad', name: 'Brake pad change', kind: 'part', placement: null, quantity: 1, unit_price: null }],
}
const say = { en: 'Activa. Brake pad. Correct?', hi: 'हिंदी', gu: 'ગુજરાતી' }
const draftResponse: InterpretResponse = { intent: 'draft', draft, issues: [], can_confirm: true, speak: say, vehicle_number: null }

type Handlers = Parameters<typeof import('../services/speech').listen>[1] & { onAudio?: (b: Blob) => void }
let handlers: Handlers

const setup = (settings: object = {}) => {
  localStorage.setItem('garagebol.settings', JSON.stringify({ language: 'hi-IN', provider: 'server', speakReplies: false, autoListen: false, ...settings }))
  return render(<MemoryRouter><SettingsProvider><VoicePage /></SettingsProvider></MemoryRouter>)
}
/** The server-provider status loads asynchronously; wait until the page shows the server path is active. */
const ready = () => screen.findByText(/Server transcription/)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.speechProviders.mockResolvedValue(serverInfo(true))
  mocks.recordingSupported.mockReturnValue(true)
  mocks.supported.mockReturnValue(true)
  mocks.interpret.mockResolvedValue(draftResponse)
  mocks.corrections.mockResolvedValue([])
  mocks.record.mockImplementation((_l: string, h: Handlers) => { handlers = h; return { stop: vi.fn(), cancel: vi.fn() } })
})

describe('language selector', () => {
  it('offers Auto, the three main languages and the other seven in a menu', async () => {
    const onChange = vi.fn()
    render(<LanguagePicker value="hi-IN" onChange={onChange} autoAvailable={false} />)
    expect(screen.getByRole('radio', { name: /hindi|हिन्दी/i })).toBeChecked()
    const menu = screen.getByLabelText('More languages')
    for (const name of ['Marathi', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Punjabi']) {
      expect(within(menu).getByRole('option', { name: new RegExp(name) })).toBeInTheDocument()
    }
    await userEvent.selectOptions(menu, 'ta-IN')
    expect(onChange).toHaveBeenCalledWith('ta-IN')
    await userEvent.click(screen.getByRole('radio', { name: /auto/i }))
    expect(onChange).toHaveBeenCalledWith('auto')
  })

  it('says plainly that Auto needs a server engine when none is configured', () => {
    render(<LanguagePicker value="auto" onChange={() => {}} autoAvailable={false} />)
    expect(screen.getByRole('radio', { name: /auto/i })).toHaveTextContent(/needs server/i)
  })

  it('labels non-translated languages as recognition-only', () => {
    render(<LanguagePicker value="ml-IN" onChange={() => {}} autoAvailable />)
    expect(screen.getByText(/Malayalam: Recognition only; read-back in English/)).toBeInTheDocument()
  })
})

describe('provider resolution', () => {
  const server = serverInfo(true)
  it('uses browser speech by default and never pretends to auto-detect with it', () => {
    const r = resolveProvider('auto', 'auto', null)
    expect(r.active).toBe('browser')
    expect(r.language).toBe('hi-IN')
    expect(r.languageNote).toMatch(/needs a server speech engine/i)
  })
  it('uses the server for Auto language when an engine exists', () => expect(resolveProvider('auto', 'auto', server).active).toBe('server'))
  it('prefers the usable server engine for every language, but never overrides an explicit Browser choice', () => {
    expect(resolveProvider('auto', 'gu-IN', server).active).toBe('server')
    expect(resolveProvider('auto', 'hi-IN', server).active).toBe('server')
    expect(resolveProvider('browser', 'hi-IN', server).active).toBe('browser')
  })
  it('falls back to the server when the browser has no recognizer', () => {
    mocks.supported.mockReturnValue(false)
    expect(resolveProvider('auto', 'gu-IN', server).active).toBe('server')
    expect(resolveProvider('auto', 'gu-IN', null).active).toBe('none')
  })
  it('reports none when the server is forced but unconfigured', () => expect(resolveProvider('server', 'hi-IN', serverInfo(false)).active).toBe('none'))
})

describe('microphone permission errors (recorder)', () => {
  it.each([
    ['NotAllowedError', 'permission'],
    ['NotFoundError', 'no-microphone'],
    ['SomethingElse', 'unknown'],
  ])('%s -> %s', (name, kind) => expect(mediaErrorKind({ name }).kind).toBe(kind))
})

describe('server recording journey', () => {
  it('shows listening only after capture starts, then transcript, provider, extracted fields', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    expect(screen.getByText('Starting microphone…')).toBeInTheDocument()
    handlers.onActive()
    expect(await screen.findByText(/Listening in Hindi/)).toBeInTheDocument()
    handlers.onProgress?.(4200, 0.5)
    expect(await screen.findByText(/Recording 0:04/)).toBeInTheDocument()

    handlers.onFinal('Activa GJ 05 AB 1234 brake pad', { provider: 'local-whisper', detectedLanguage: 'hi', durationMs: 1800, warnings: [], corrections: [] })
    expect(await screen.findByText(/“Activa GJ 05 AB 1234 brake pad”/)).toBeInTheDocument()
    expect(screen.getByText('Local Whisper (server)')).toBeInTheDocument()
    expect(screen.getByTestId('language-line')).toHaveTextContent(/engine reported Hindi \/ Hinglish \(hi\)/)
    expect(screen.getByText(/Accuracy score: not provided/)).toBeInTheDocument() // never fabricated
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
    expect(screen.getByText('GJ 05 AB 1234')).toBeInTheDocument()
    expect(mocks.createJob).not.toHaveBeenCalled() // nothing saved before confirmation
  })

  it('proposes vocabulary fixes without touching the original; accepting re-extracts but keeps the original visible', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onFinal('break pad change Activa GJ 05 AB 1234', {
      provider: 'local-whisper', corrections: [{ heard: 'break pad', suggestion: 'brake pad', start: 0, end: 9, reason: 'x' }],
    })
    expect(await screen.findByText(/Possible mis-hearings/)).toBeInTheDocument()
    expect(mocks.interpret).toHaveBeenCalledTimes(1)
    expect(mocks.interpret.mock.calls[0][0].transcript).toBe('break pad change Activa GJ 05 AB 1234') // uncorrected text first

    await user.click(screen.getByRole('button', { name: /use suggested wording/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(mocks.interpret.mock.calls[1][0].transcript).toBe('brake pad change Activa GJ 05 AB 1234')
    expect(mocks.interpret.mock.calls[1][0].stage).toBe('idle') // a corrected transcript rebuilds the draft, not a reply
    expect(await screen.findByText(/“break pad change Activa GJ 05 AB 1234”/)).toBeInTheDocument() // original still shown
    expect(screen.getByText(/Extracted from the corrected text/)).toBeInTheDocument()
  })

  it('keeps the recording when transcription fails and offers retry + manual entry', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }))
    handlers.onError('server-speech', 'The speech service timed out.')
    expect(await screen.findByRole('alert')).toHaveTextContent('timed out')
    expect(screen.getByLabelText(/type what you would have said/i)).toBeEnabled()
    mocks.transcribeBlob.mockImplementation(async (_b: Blob, _l: string, h: { onFinal: (t: string, m: object) => void }) => h.onFinal('Activa GJ 05 AB 1234 brake pad', { provider: 'local-whisper' }))
    await user.click(screen.getByRole('button', { name: /retry transcription/i }))
    expect(mocks.transcribeBlob).toHaveBeenCalledTimes(1)
    expect(mocks.transcribeBlob.mock.calls[0][0]).toBeInstanceOf(Blob) // same recording, no re-speaking
    expect(await screen.findByText('Job preview')).toBeInTheDocument()
  })

  it('retries the saved recording in another language', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onActive()
    handlers.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }))
    handlers.onFinal('garbled', { provider: 'local-whisper' })
    await screen.findByText(/“garbled”/)
    mocks.transcribeBlob.mockImplementation(async (_b: Blob, _l: string, h: { onFinal: (t: string, m: object) => void }) => h.onFinal('ઓઇલ ચેન્જ', { provider: 'local-whisper' }))
    await user.click(screen.getByRole('button', { name: /wrong language/i }))
    await user.click(screen.getByRole('button', { name: 'ગુજરાતી' }))
    expect(mocks.transcribeBlob.mock.calls[0][1]).toBe('gu-IN')
    expect(mocks.record).toHaveBeenCalledTimes(1) // did not record again
  })

  it('microphone permission denied never shows a fake listening state', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    handlers.onError('permission', 'Microphone permission was denied.')
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission was denied/i)
    expect(screen.queryByText(/Listening in/)).not.toBeInTheDocument()
  })
})

describe('registration correction', () => {
  it('shows server feedback for an incomplete plate and sends exactly what was typed - never auto-completed', async () => {
    const user = userEvent.setup()
    mocks.parseRegistration.mockResolvedValue({ status: 'partial', original: 'GJ 05 AB 123', normalized: null, formatted: null, interpreted: 'GJ 05 AB 123', parts: {}, problems: ['The last part needs exactly 4 digits; heard 3.'] })
    mocks.preview.mockResolvedValue({ draft: { ...draft, vehicle_number: null }, issues: [{ code: 'missing_registration', severity: 'blocking', message: say }], can_confirm: false, speak: say })
    setup({ provider: 'auto' })
    await user.type(screen.getByLabelText(/type what you would have said/i), 'Activa GJ 05 AB 1234 brake pad')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /edit number/i }))
    const box = screen.getByLabelText(/vehicle number/i)
    await user.clear(box)
    await user.type(box, 'GJ 05 AB 123')
    expect(await screen.findByText(/needs exactly 4 digits/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /apply/i }))
    await waitFor(() => expect(mocks.preview).toHaveBeenCalled())
    expect(mocks.preview.mock.calls[0][0].draft.vehicle_number).toBe('GJ 05 AB 123')
    expect(screen.getByRole('button', { name: /confirm & save/i })).toBeDisabled()
  })
})
