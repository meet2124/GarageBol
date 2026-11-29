import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantPanel } from '../components/voice/AssistantPanel'
import { SettingsProvider } from '../hooks/useSettings'
import { useVoiceJob } from '../hooks/useVoiceJob'
import SettingsPage from '../pages/SettingsPage'
import type { DraftJob, InterpretResponse, Issue, Job, LocalizedText, ProvidersResponse } from '../types'
import { installFakeTts, type FakeTts } from './fakeTts'

const mocks = vi.hoisted(() => ({
  interpret: vi.fn(), preview: vi.fn(), createJob: vi.fn(), corrections: vi.fn(async () => []), speechProviders: vi.fn(),
  garage: vi.fn(async () => ({ name: 'Raju Motors' })), priceList: vi.fn(async () => []), renameGarage: vi.fn(),
  record: vi.fn(), listen: vi.fn(), transcribeBlob: vi.fn(), recordingSupported: vi.fn(() => true), supported: vi.fn(() => true),
}))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: {
    interpret: mocks.interpret, preview: mocks.preview, createJob: mocks.createJob, corrections: mocks.corrections, speechProviders: mocks.speechProviders,
    garage: mocks.garage, priceList: mocks.priceList, renameGarage: mocks.renameGarage,
  },
}))
vi.mock('../services/recorder', async (orig) => ({
  ...(await orig<typeof import('../services/recorder')>()),
  record: mocks.record, transcribeBlob: mocks.transcribeBlob, recordingSupported: mocks.recordingSupported,
}))
vi.mock('../services/speech', async (orig) => ({ ...(await orig<typeof import('../services/speech')>()), listen: mocks.listen, recognitionSupported: mocks.supported }))

const said: LocalizedText = { en: 'Your Activa number is GJ zero-five. Is everything correct?', hi: 'आपकी Activa का नंबर GJ शून्य-पाँच है। क्या यह सही है?', gu: 'તમારી Activa નો નંબર GJ શૂન્ય-પાંચ છે. શું આ બરાબર છે?' }
const base = { kind: 'browser' as const, available: true, reason: 'ok', runs_on: 'Browser', supports_auto_detect: false, supports_code_switching: 'unknown', server_side: false, languages_claimed: [], tested_languages: [] }
const server: ProvidersResponse = {
  providers: [{ ...base, id: 'browser', label: 'Browser speech' }, { ...base, id: 'sarvam', label: 'Sarvam', kind: 'cloud', server_side: true, runs_on: 'Sarvam AI' }],
  server_transcription_available: true, default_provider: 'sarvam', languages: [], max_upload_bytes: 1, note: '',
}
const draft: DraftJob = {
  vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', transcript: 'x', language: 'hi-IN', status: 'draft', confirmed: false,
  items: [{ key: 'brake_pad', name: 'Brake pad', kind: 'part', placement: null, quantity: 1, unit_price: null }],
}
const res = (intent: InterpretResponse['intent'], issues: Issue[] = []): InterpretResponse => ({ intent, draft, issues, can_confirm: true, speak: said, vehicle_number: null })
const CHECK: Issue = { code: 'check_registration', severity: 'warning', message: { en: 'check', hi: 'check', gu: 'check' } }
const savedJob = { id: 9, job_number: 'GB-0009', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', spoken_confirmation: { en: 'Saved. Job GB-0009.', hi: 'सेव हो गया।', gu: 'સેવ થયું.' } } as unknown as Job

let fake: FakeTts
beforeEach(() => {
  fake = installFakeTts()
  vi.clearAllMocks()
  localStorage.clear()
  mocks.speechProviders.mockResolvedValue(server)
  mocks.interpret.mockResolvedValue(res('draft'))
  mocks.record.mockImplementation(() => ({ stop: vi.fn(), cancel: vi.fn() }))
})

// ===================================================================================================================
describe('assistant panel: what GarageBol says and how to control it', () => {
  const panel = (over: Partial<React.ComponentProps<typeof AssistantPanel>> = {}) =>
    render(<AssistantPanel said={said} lang="hi-IN" id="u1" rate={0.8} voiceUris={{ 'hi-IN': 'uri:Hindi Voice' }} autoSpeak={false} {...over} />)

  it('shows the reply as text in its own language and plays it with the chosen voice and speed', async () => {
    const user = userEvent.setup()
    panel()
    expect(screen.getByText(said.hi)).toBeInTheDocument()
    expect(screen.getByText('Hindi')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Press Play to hear it') // automatic read-back is off: nothing spoke by itself
    expect(fake.spoken).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: /^play$/i }))
    expect(fake.spoken).toEqual([{ key: 'u1:play', text: said.hi, lang: 'hi-IN', voiceUri: 'uri:Hindi Voice', rate: 0.8, force: true }])
  })

  it('Pause, Stop and Resume only offer what makes sense, and call the engine', async () => {
    const user = userEvent.setup()
    panel()
    expect(screen.getByRole('button', { name: /pause/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /stop/i })).toBeDisabled()
    act(() => fake.force({ status: 'speaking', text: said.hi, key: 'u1', lang: 'hi-IN', voiceName: 'Hindi Voice' }))
    expect(screen.getByRole('status')).toHaveTextContent('Speaking… · Hindi Voice')
    expect(screen.getByRole('button', { name: /^play$/i })).toBeDisabled() // no overlapping speech from a second Play
    await user.click(screen.getByRole('button', { name: /pause/i }))
    expect(fake.pause).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: /resume/i })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent('Paused')
    await user.click(screen.getByRole('button', { name: /resume/i }))
    expect(fake.resume).toHaveBeenCalledTimes(1)
    await user.click(await screen.findByRole('button', { name: /stop/i }))
    expect(fake.stop).toHaveBeenCalledTimes(1)
  })

  it('while the voice is still loading it says so (not "Finished"), Stop is available and Play is not', async () => {
    const user = userEvent.setup()
    panel({ autoSpeak: true })
    act(() => fake.force({ status: 'loading', text: said.hi, key: 'u1', lang: 'hi-IN' }))
    expect(screen.getByRole('status')).toHaveTextContent('Getting the voice ready…')
    expect(screen.getByRole('status')).not.toHaveTextContent('Finished')
    expect(screen.getByRole('button', { name: /^play$/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /pause/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /stop/i }))
    expect(fake.stop).toHaveBeenCalledTimes(1)
  })

  it('Replay speaks it again, even after it finished', async () => {
    const user = userEvent.setup()
    panel({ autoSpeak: true })
    act(() => fake.force({ status: 'idle', text: said.hi, key: 'u1', lang: 'hi-IN' }))
    expect(screen.getByRole('status')).toHaveTextContent('Finished')
    await user.click(screen.getByRole('button', { name: /replay/i }))
    expect(fake.spoken.at(-1)).toMatchObject({ text: said.hi, force: true })
  })

  it('Gujarati with no Gujarati voice: text stays, the problem is explained, and any other voice is an explicit choice', async () => {
    const user = userEvent.setup()
    panel({ lang: 'gu-IN', id: 'g1', voiceUris: {} })
    expect(screen.getByText(said.gu)).toBeInTheDocument()
    const note = await screen.findByRole('note')
    expect(note).toHaveTextContent('No Gujarati voice is installed')
    expect(note).toHaveTextContent("will not be read with a different language's voice")
    expect(fake.spoken).toHaveLength(0) // nothing was spoken, in any voice
    await user.click(within(note).getByRole('button', { name: /hindi/i }))
    expect(fake.spoken.at(-1)).toMatchObject({ lang: 'hi-IN', text: said.hi, force: true }) // the Hindi TEXT in the Hindi voice - the mechanic chose it
    await user.click(within(note).getByRole('button', { name: /english/i }))
    expect(fake.spoken.at(-1)).toMatchObject({ lang: 'en-IN', text: said.en })
  })

  it('with no Hindi or English voice either, no alternatives are offered', () => {
    fake.voices = { 'hi-IN': [], 'en-IN': [], 'gu-IN': [] }
    panel({ lang: 'gu-IN', id: 'g2' })
    expect(screen.getByRole('note')).toHaveTextContent('No Gujarati voice')
    expect(screen.queryByRole('button', { name: /^hindi$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^english$/i })).not.toBeInTheDocument()
  })

  it('languages without a translated read-back are read in English, and say so', () => {
    panel({ lang: 'mr-IN', id: 'm1' })
    expect(screen.getByText(said.en)).toBeInTheDocument()
    expect(screen.getByText(/Marathi replies are read in English/)).toBeInTheDocument()
    expect(screen.getByText('English')).toBeInTheDocument()
  })

  it('a browser that blocked autoplay explains it and Play still works', async () => {
    panel({ autoSpeak: true })
    act(() => fake.force({ status: 'idle', text: said.hi, key: 'u1', lang: 'hi-IN', issue: 'blocked', issueMessage: 'Your browser needs a tap before it will speak. Press Play to hear the reply.' }))
    expect(screen.getByRole('note')).toHaveTextContent('Press Play to hear the reply')
    await userEvent.setup().click(screen.getByRole('button', { name: /^play$/i }))
    expect(fake.spoken).toHaveLength(1)
  })

  it('is a labelled live region so the state is announced', () => {
    panel()
    expect(screen.getByTestId('assistant-panel')).toHaveTextContent('GarageBol says')
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
  })
})

// ===================================================================================================================
describe('the voice journey: spoken once, in order, and only when it is true', () => {
  const settings = (over: object = {}) => ({ language: 'hi-IN' as const, provider: 'server' as const, server, speakReplies: true, autoListen: false, voiceRate: 0.9, voiceUris: { 'hi-IN': 'uri:Hindi Voice' }, ...over })

  it('the read-back is spoken exactly once per utterance - re-renders never repeat it', async () => {
    const { result, rerender } = renderHook((p: ReturnType<typeof settings>) => useVoiceJob(p), { initialProps: settings() })
    act(() => result.current.submitText('Activa GJ 05 AB 1234 brake pad'))
    await waitFor(() => expect(fake.spoken).toHaveLength(1))
    expect(fake.spoken[0]).toMatchObject({ text: said.hi, lang: 'hi-IN', rate: 0.9, voiceUri: 'uri:Hindi Voice' })
    for (let i = 0; i < 5; i++) rerender(settings({ voiceRate: 0.9 })) // unrelated state changes
    act(() => result.current.acknowledgePlate())
    expect(fake.spoken).toHaveLength(1)
    act(() => result.current.submitText('oil change bhi'))
    await waitFor(() => expect(fake.spoken).toHaveLength(2)) // a NEW utterance gets its own read-back
    expect(fake.spoken[0].key).not.toBe(fake.spoken[1].key)
  })

  it('with automatic read-back off the reply is shown but nothing is spoken', async () => {
    const { result } = renderHook(() => useVoiceJob(settings({ speakReplies: false })))
    act(() => result.current.submitText('Activa GJ 05 AB 1234 brake pad'))
    await waitFor(() => expect(result.current.assistantSaid).toEqual(said))
    expect(fake.spoken).toHaveLength(0)
    expect(result.current.assistantLang).toBe('hi-IN')
  })

  it('starting a new recording silences the voice first', async () => {
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('x'))
    await waitFor(() => expect(fake.spoken).toHaveLength(1))
    fake.stop.mockClear()
    act(() => result.current.startListening())
    expect(fake.stop).toHaveBeenCalled()
  })

  it('leaving the page stops the voice', async () => {
    const { result, unmount } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('x'))
    await waitFor(() => expect(fake.spoken).toHaveLength(1))
    fake.stop.mockClear()
    unmount()
    expect(fake.stop).toHaveBeenCalled()
  })

  it('hands-free: the microphone reopens only after the read-back FINISHED', async () => {
    const { result } = renderHook(() => useVoiceJob(settings({ autoListen: true })))
    act(() => result.current.submitText('x'))
    await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(1))
  })

  it.each([['stopped'], ['no-voice'], ['unsupported'], ['blocked'], ['failed']] as const)('hands-free does NOT reopen the microphone when the read-back ended as "%s"', async (outcome) => {
    fake.outcome = outcome
    const { result } = renderHook(() => useVoiceJob(settings({ autoListen: true })))
    act(() => result.current.submitText('x'))
    await waitFor(() => expect(result.current.draft).not.toBeNull())
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(mocks.record).not.toHaveBeenCalled()
  })

  it('a Gujarati answer with no Gujarati voice is shown as text, asked of the voice in Gujarati only, and never auto-listens', async () => {
    fake.outcome = 'no-voice'
    const { result } = renderHook(() => useVoiceJob(settings({ language: 'gu-IN', autoListen: true })))
    act(() => result.current.submitText('એક્ટિવા GJ 05 AB 1234'))
    await waitFor(() => expect(fake.spoken).toHaveLength(1))
    expect(fake.spoken[0]).toMatchObject({ lang: 'gu-IN', text: said.gu })
    expect(result.current.assistantSaid?.gu).toBe(said.gu) // the text is there for the screen
    expect(mocks.record).not.toHaveBeenCalled()
  })

  it('a spoken "yes" only counts as checking the number if the read-back was really heard', async () => {
    mocks.createJob.mockResolvedValue(savedJob)
    mocks.interpret.mockResolvedValueOnce(res('draft', [CHECK])).mockResolvedValueOnce(res('confirm', [CHECK]))
    fake.outcome = 'no-voice' // the number was NOT read aloud
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('Activa jee jay zero five'))
    await waitFor(() => expect(result.current.plateCheck).not.toBeNull())
    act(() => result.current.submitText('haan sahi hai'))
    await waitFor(() => expect(result.current.error?.kind).toBe('rejected'))
    expect(mocks.createJob).not.toHaveBeenCalled() // an inaudible read-back is not a verified number
  })

  it('...and does count when the read-back finished', async () => {
    mocks.createJob.mockResolvedValue(savedJob)
    mocks.interpret.mockResolvedValueOnce(res('draft', [CHECK])).mockResolvedValueOnce(res('confirm', [CHECK]))
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('Activa jee jay zero five'))
    await waitFor(() => expect(result.current.plateCheck).not.toBeNull())
    act(() => result.current.submitText('haan sahi hai'))
    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledTimes(1))
  })

  it('"saved" is announced only AFTER the server confirmed the save - never before', async () => {
    let finish: (j: Job) => void = () => undefined
    mocks.createJob.mockReturnValue(new Promise<Job>((r) => { finish = r }))
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('Activa GJ 05 AB 1234 brake pad'))
    await waitFor(() => expect(result.current.canConfirm).toBe(true))
    const before = fake.spoken.length
    act(() => result.current.confirmByTap())
    await waitFor(() => expect(mocks.createJob).toHaveBeenCalled())
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(fake.spoken.length).toBe(before) // still saving: nothing about "saved" was said
    expect(fake.spoken.some((s) => s.key.startsWith('saved-'))).toBe(false)
    await act(async () => finish(savedJob))
    await waitFor(() => expect(fake.spoken.some((s) => s.key === 'saved-9')).toBe(true))
    expect(fake.spoken.at(-1)).toMatchObject({ text: savedJob.spoken_confirmation!.hi })
  })

  it('a failed save is never announced as saved', async () => {
    mocks.createJob.mockRejectedValue(new Error('Server error'))
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('Activa GJ 05 AB 1234 brake pad'))
    await waitFor(() => expect(result.current.canConfirm).toBe(true))
    act(() => result.current.confirmByTap())
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(fake.spoken.some((s) => s.key.startsWith('saved-'))).toBe(false)
  })

  it('discarding a job forgets what was spoken, so the next job can speak', async () => {
    const { result } = renderHook(() => useVoiceJob(settings()))
    act(() => result.current.submitText('x'))
    await waitFor(() => expect(fake.spoken).toHaveLength(1))
    const reset = vi.spyOn(fake, 'reset')
    act(() => result.current.discard())
    expect(reset).toHaveBeenCalled()
  })
})

// ===================================================================================================================
describe('settings: voice, speed and read-back', () => {
  const page = () => render(<MemoryRouter><SettingsProvider><SettingsPage /></SettingsProvider></MemoryRouter>)
  const stored = () => JSON.parse(localStorage.getItem('garagebol.settings') ?? '{}')

  it('lists the voices that really exist per language and says plainly which language has none', async () => {
    fake.voices = { 'hi-IN': [{ uri: 'h1', name: 'Hindi Neerja', lang: 'hi-IN', local: true }, { uri: 'h2', name: 'Hindi Madhur', lang: 'hi-IN', local: false }], 'en-IN': [{ uri: 'e1', name: 'English Ravi', lang: 'en-IN', local: true }], 'gu-IN': [] }
    page()
    const hi = await screen.findByRole('combobox', { name: 'Hindi voice' })
    expect(within(hi).getAllByRole('option').map((o) => o.textContent)).toEqual(['Automatic - best match', 'Hindi Neerja', 'Hindi Madhur'])
    expect(screen.queryByRole('combobox', { name: 'Gujarati voice' })).not.toBeInTheDocument()
    expect(screen.getByText('No Gujarati voice installed')).toBeInTheDocument()
    expect(screen.getByText(/Install a Gujarati voice in your system or browser settings/)).toBeInTheDocument()
  })

  it('a chosen voice and the speed are saved, and Test uses both', async () => {
    fake.voices = { 'hi-IN': [{ uri: 'h1', name: 'Hindi Neerja', lang: 'hi-IN', local: true }, { uri: 'h2', name: 'Hindi Madhur', lang: 'hi-IN', local: false }], 'en-IN': [], 'gu-IN': [] }
    const user = userEvent.setup()
    page()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Hindi voice' }), 'h2')
    expect(stored().voiceUris).toEqual({ 'hi-IN': 'h2' })
    const speed = screen.getByRole('slider', { name: /voice speed/i })
    expect(speed).toHaveAttribute('min', '0.6')
    expect(speed).toHaveAttribute('max', '1.4')
    fireEvent.change(speed, { target: { value: '1.15' } })
    expect(stored().voiceRate).toBeCloseTo(1.15, 5)
    expect(speed).toHaveAttribute('aria-valuetext', expect.stringMatching(/times normal speed/))
    await user.click(screen.getAllByRole('button', { name: /test/i })[0])
    expect(fake.spoken.at(-1)).toMatchObject({ lang: 'hi-IN', voiceUri: 'h2', force: true, rate: stored().voiceRate })
    expect(fake.spoken.at(-1)!.text).toMatch(/गैराजबोल/)
  })

  it('automatic read-back and hands-free are plain switches; hands-free needs read-back', async () => {
    const user = userEvent.setup()
    page()
    const readback = await screen.findByRole('switch', { name: /read the job back aloud automatically/i })
    const handsFree = screen.getByRole('switch', { name: /listen again after the read-back/i })
    expect(readback).toBeChecked()
    expect(handsFree).toBeEnabled()
    await user.click(readback)
    expect(stored().speakReplies).toBe(false)
    expect(handsFree).toBeDisabled()
  })

  it('automatic language detection is its own switch and maps to the Auto language', async () => {
    mocks.speechProviders.mockResolvedValue(server)
    const user = userEvent.setup()
    page()
    const sw = await screen.findByRole('switch', { name: /detect my language automatically/i })
    await waitFor(() => expect(sw).toBeEnabled()) // the speech service answered
    expect(sw).not.toBeChecked()
    await user.click(sw)
    expect(stored().language).toBe('auto')
    await user.click(screen.getByRole('switch', { name: /detect my language automatically/i }))
    expect(stored().language).toBe('hi-IN')
  })

  it('the default look is light', () => {
    page()
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })
})
