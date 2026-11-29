import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeTts } from './fakeTts'
import { SettingsProvider } from '../hooks/useSettings'
import { useVoiceJob } from '../hooks/useVoiceJob'
import VoicePage from '../pages/VoicePage'
import type { DraftJob, InterpretResponse, ProvidersResponse } from '../types'

// Regression tests for "the transcript on screen is from the wrong recording". The whole Speak page runs for real.
// Mocked: GarageBol's API client, MediaRecorder capture and speech synthesis - exactly the external boundaries.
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

const base = { kind: 'browser' as const, available: true, reason: 'ok', runs_on: 'Browser', supports_auto_detect: false, supports_code_switching: 'unknown', server_side: false, languages_claimed: [], tested_languages: [] }
const server: ProvidersResponse = {
  providers: [
    { ...base, id: 'browser', label: 'Browser speech' },
    { ...base, id: 'sarvam', label: 'Sarvam saaras:v4 (server)', kind: 'cloud', server_side: true, supports_auto_detect: true, runs_on: 'Sarvam AI (third party)' },
  ],
  server_transcription_available: true, default_provider: 'sarvam', languages: [], max_upload_bytes: 1, note: '',
}

const HI = 'Activa hai, G J zero five A B one two three four, front brake pad change'
const GU = 'એક્ટિવા, ઓઇલ ચેન્જ પણ કરજો'
const HI2 = 'हाँ, एयर फ़िल्टर भी बदल दो'

const draftOf = (plate: string, items: string[], transcript: string): DraftJob => ({
  vehicle_number: plate, vehicle_model: 'Activa', transcript, language: 'hi-IN', status: 'draft', confirmed: false,
  items: items.map((k) => ({ key: k, name: k.replace('_', ' '), kind: 'part' as const, placement: null, quantity: 1, unit_price: null })),
})
const say = { en: 'Correct?', hi: 'सही?', gu: 'સાચું?' }
const res = (intent: InterpretResponse['intent'], draft: DraftJob): InterpretResponse => ({ intent, draft, issues: [], can_confirm: true, speak: say, vehicle_number: null })
const meta = (detected: string | null, extra: object = {}) => ({
  provider: 'sarvam', model: 'saaras:v4', mode: 'codemix', detectedLanguage: detected, languageProbability: 0.97, languageSent: 'unknown',
  durationMs: 900, warnings: [], corrections: [], ...extra,
})

type Handlers = Parameters<typeof import('../services/speech').listen>[1] & { onAudio?: (b: Blob, ms?: number) => void }
const recs: Handlers[] = []
const recLanguages: string[] = []
const recIds: (string | undefined)[] = []
const cancels: ReturnType<typeof vi.fn>[] = []

const setup = (settings: object = {}) => {
  localStorage.setItem('garagebol.settings', JSON.stringify({ language: 'auto', provider: 'auto', speakReplies: false, autoListen: false, ...settings }))
  return render(<MemoryRouter><SettingsProvider><VoicePage /></SettingsProvider></MemoryRouter>)
}
const ready = () => screen.findByText(/Server transcription/)

/** Tap the mic and let the (mocked) recorder deliver a transcript the way the real recorder does. */
async function record(user: ReturnType<typeof userEvent.setup>, text: string, m: object) {
  await user.click(screen.getByRole('button', { name: /start listening/i }))
  const h = recs[recs.length - 1]
  await act(async () => { h.onActive(); h.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }), 3000); h.onFinal(text, m as never) })
  return h
}
const card = () => screen.getByTestId('heard-card')
const quoted = (t: string) => `“${t}”`

beforeEach(() => {
  installFakeTts()
  vi.clearAllMocks()
  localStorage.clear()
  recs.length = recLanguages.length = recIds.length = cancels.length = 0
  mocks.speechProviders.mockResolvedValue(server)
  mocks.recordingSupported.mockReturnValue(true)
  mocks.supported.mockReturnValue(true)
  mocks.corrections.mockResolvedValue([])
  mocks.record.mockImplementation((lang: string, h: Handlers, id?: string) => {
    recs.push(h); recLanguages.push(lang); recIds.push(id)
    const cancel = vi.fn()
    cancels.push(cancel)
    return { stop: vi.fn(), cancel }
  })
})

// ===================================================================================================================
describe('"What I heard" always belongs to the latest recording', () => {
  it.each([
    ['Hindi then Gujarati', HI, 'hi-IN', GU, 'gu-IN'],
    ['Gujarati then Hindi', GU, 'gu-IN', HI2, 'hi-IN'],
  ])('%s: the second transcript, its language and the job all replace the first', async (_name, first, firstLang, second, secondLang) => {
    mocks.interpret
      .mockResolvedValueOnce(res('draft', draftOf('GJ05AB1234', ['brake_pad'], first)))
      .mockResolvedValueOnce(res('update', draftOf('GJ05AB1234', ['brake_pad', 'oil_change'], first + ' | ' + second)))
    const user = userEvent.setup()
    setup()
    await ready()

    await record(user, first, meta(firstLang))
    await screen.findByText('Job preview')
    expect(within(card()).getByText(quoted(first))).toBeInTheDocument()
    expect(screen.getByTestId('language-line')).toHaveTextContent(firstLang)

    await user.click(screen.getByRole('button', { name: /start listening/i })) // second recording begins
    expect(within(card()).getByRole('status')).toHaveTextContent(/previous recording/i) // old text is labelled, not passed off as current
    expect(within(card()).getByText(quoted(first))).toBeInTheDocument()

    await act(async () => { recs[1].onActive(); recs[1].onFinal(second, meta(secondLang) as never) })
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(await within(card()).findByText(quoted(second))).toBeInTheDocument() // the NEW words
    expect(screen.queryByText(quoted(first))).not.toBeInTheDocument() // the old words are no longer shown as "heard"
    expect(within(card()).queryByRole('status')).not.toBeInTheDocument() // no stale badge any more
    expect(screen.getByTestId('language-line')).toHaveTextContent(secondLang) // language belongs to the SAME response as the text
    expect(screen.getByTestId('language-line')).not.toHaveTextContent(firstLang)
    expect(mocks.interpret.mock.calls[1][0].transcript).toBe(second)
    expect(mocks.createJob).not.toHaveBeenCalled()
  })

  it('every recording gets its own unique id, which is handed to the recorder', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('hi-IN'))
    await screen.findByText('Job preview')
    await record(user, GU, meta('gu-IN'))
    expect(recIds).toHaveLength(2)
    expect(recIds[0]).toBeTruthy()
    expect(recIds[1]).toBeTruthy()
    expect(recIds[0]).not.toBe(recIds[1])
  })

  it('a failed recording after a successful one never leaves the old transcript looking current', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('hi-IN'))
    await screen.findByText('Job preview')

    await user.click(screen.getByRole('button', { name: /start listening/i }))
    await act(async () => { recs[1].onActive(); recs[1].onError('server-speech', 'The speech service is rate-limiting requests. Wait a moment and try again.') })
    expect(await screen.findByRole('alert')).toHaveTextContent('rate-limiting')
    expect(within(card()).getByRole('status')).toHaveTextContent(/previous recording/i) // still labelled as the OLD one
    expect(within(card()).getByText(quoted(HI))).toBeInTheDocument() // not discarded either
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(mocks.interpret).toHaveBeenCalledTimes(1) // the failure did not trigger any interpretation
  })

  it('cancelling a new recording makes the earlier transcript current again', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('hi-IN'))
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    await act(async () => recs[1].onActive())
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(within(card()).queryByRole('status')).not.toBeInTheDocument()
    expect(within(card()).getByText(quoted(HI))).toBeInTheDocument()
  })
})

// ===================================================================================================================
describe('old asynchronous responses cannot overwrite newer ones', () => {
  it('a late result from a cancelled recording is ignored after the newer recording arrived', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], GU)))
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i })) // recording #1
    await act(async () => recs[0].onActive())
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(cancels[0]).toHaveBeenCalled()

    await record(user, GU, meta('gu-IN')) // recording #2 completes first
    await screen.findByText('Job preview')
    await act(async () => { recs[0].onFinal(HI, meta('hi-IN') as never) }) // #1's response limps in late
    await act(async () => { recs[0].onError('server-speech', 'late failure from #1') })
    expect(within(card()).getByText(quoted(GU))).toBeInTheDocument()
    expect(screen.queryByText(quoted(HI))).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mocks.interpret).toHaveBeenCalledTimes(1) // the stale transcript was never even interpreted
  })

  it('two rapid consecutive recordings (hands-free reopen): only the newest result is shown', async () => {
    mocks.interpret.mockResolvedValueOnce(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI))).mockResolvedValue(res('update', draftOf('GJ05AB1234', ['brake_pad', 'oil_change'], GU)))
    const user = userEvent.setup()
    setup({ speakReplies: true, autoListen: true }) // after each read-back the microphone reopens by itself
    await ready()
    await record(user, HI, meta('hi-IN'))
    await waitFor(() => expect(recs).toHaveLength(2)) // read-back finished -> recording #2 started automatically
    await act(async () => { recs[1].onActive(); recs[1].onFinal(GU, meta('gu-IN') as never) })
    await waitFor(() => expect(within(card()).getByText(quoted(GU))).toBeInTheDocument())
    await act(async () => { recs[0].onFinal('duplicate late delivery of the first recording', meta('hi-IN') as never) }) // #1 delivers AGAIN
    await waitFor(() => expect(recs.length).toBeGreaterThanOrEqual(2))
    expect(screen.queryByText(quoted('duplicate late delivery of the first recording'))).not.toBeInTheDocument()
    expect(within(card()).getByText(quoted(GU))).toBeInTheDocument()
    expect(mocks.interpret.mock.calls.map((c) => c[0].transcript)).toEqual([HI, GU]) // exactly the two real utterances, in order
  })

  it('the slower of two interpretations never overwrites the newer one (hook level, out-of-order network)', async () => {
    const waiting = new Map<string, (r: InterpretResponse) => void>()
    mocks.interpret.mockImplementation((req: { transcript: string }) => new Promise<InterpretResponse>((r) => waiting.set(req.transcript, r)))
    const { result } = renderHook(() => useVoiceJob({ language: 'auto', provider: 'server', server, speakReplies: false, autoListen: false }))
    act(() => result.current.submitText('first message'))
    act(() => result.current.submitText('second message'))
    await waitFor(() => expect(waiting.size).toBe(2))
    await act(async () => waiting.get('second message')!(res('draft', draftOf('GJ23AB1023', ['oil_change'], 'second message')))) // newer answers first
    await act(async () => waiting.get('first message')!(res('draft', draftOf('GJ05AB1234', ['brake_pad'], 'first message')))) // older answers LAST
    expect(result.current.heard?.text).toBe('second message')
    expect(result.current.draft?.vehicle_number).toBe('GJ23AB1023') // the older response did not replace the newer draft
    expect(result.current.draft?.transcript).toBe('second message')
  })

  it('a slow transcription that finishes after the user moved on is dropped (retry flow, hook level)', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const pending: { id?: string; cancelled?: () => boolean; onFinal?: (t: string, m: object) => void }[] = []
    mocks.transcribeBlob.mockImplementation(async (_b: Blob, _l: string, h: { onFinal: (t: string, m: object) => void }, cancelled: () => boolean, o: { utteranceId?: string }) => {
      pending.push({ id: o.utteranceId, cancelled, onFinal: h.onFinal })
    })
    const { result } = renderHook(() => useVoiceJob({ language: 'auto', provider: 'server', server, speakReplies: false, autoListen: false }))
    // get a recording into the hook, then retry it twice in different languages
    act(() => result.current.startListening())
    await act(async () => { recs[0].onAudio?.(new Blob(['x'], { type: 'audio/webm' }), 2000); recs[0].onFinal(HI, meta('hi-IN') as never) })
    await waitFor(() => expect(result.current.heard?.text).toBe(HI))
    act(() => result.current.retryTranscription('gu-IN')) // slow request A
    act(() => result.current.retryTranscription('hi-IN')) // newer request B
    expect(pending).toHaveLength(2)
    expect(pending[0].id).not.toBe(pending[1].id)
    expect(pending[0].cancelled!()).toBe(true) // A is known to be superseded: the recorder layer drops it
    expect(pending[1].cancelled!()).toBe(false)
    await act(async () => pending[1].onFinal!('નવો જવાબ', meta('gu-IN')))
    await act(async () => pending[0].onFinal!('જૂનો ધીમો જવાબ', meta('gu-IN'))) // even if it slipped through, the hook ignores it
    expect(result.current.heard?.text).toBe('નવો જવાબ')
  })
})

// ===================================================================================================================
describe('language selection reaches the recorder and the transcript card says what really happened', () => {
  it.each([
    ['auto', 'Auto-detect'],
    ['hi-IN', 'Hindi / Hinglish (hi-IN)'],
    ['gu-IN', 'Gujarati (gu-IN)'],
    ['en-IN', 'English (India) (en-IN)'],
  ])('selected %s is the language handed to the recorder and shown as "You chose"', async (selected, label) => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup({ language: selected })
    await ready()
    await record(user, HI, meta(selected === 'auto' ? 'gu-IN' : selected, { requestedLanguage: selected }))
    await screen.findByText('Job preview')
    expect(recLanguages[0]).toBe(selected) // the UI choice - not an environment default - is what is uploaded
    expect(screen.getByTestId('language-line')).toHaveTextContent(`You chose ${label}`)
  })

  it('shows the language the ENGINE returned, not merely the selected one', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], GU)))
    const user = userEvent.setup()
    setup({ language: 'auto' })
    await ready()
    await record(user, GU, meta('gu-IN'))
    await screen.findByText('Job preview')
    expect(screen.getByTestId('language-line')).toHaveTextContent('You chose Auto-detect · engine reported Gujarati (gu-IN)')
  })

  it('warns when a forced language disagrees with what the engine reports', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], GU)))
    const user = userEvent.setup()
    setup({ language: 'hi-IN' })
    await ready()
    await record(user, GU, meta('gu-IN'))
    expect(await screen.findByText(/You selected Hindi \/ Hinglish \(hi-IN\) but the engine reports Gujarati \(gu-IN\)/)).toBeInTheDocument()
  })

  it('a language GarageBol does not offer is shown as its raw code, never relabelled as English', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('od-IN'))
    await screen.findByText('Job preview')
    expect(screen.getByTestId('language-line')).toHaveTextContent('engine reported od-IN')
    expect(screen.getByTestId('language-line')).not.toHaveTextContent(/English/)
  })

  it('says "no language" when the engine returned none (forced language), and labels the probability as language detection only', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234', ['brake_pad'], HI)))
    const user = userEvent.setup()
    setup({ language: 'hi-IN' })
    await ready()
    await record(user, HI, meta(null, { languageProbability: null }))
    await screen.findByText('Job preview')
    expect(screen.getByTestId('language-line')).toHaveTextContent('engine reported no language')
    expect(screen.queryByText(/probability/i)).not.toBeInTheDocument()
  })
})

// ===================================================================================================================
describe('transcript, job preview and vehicle number stay consistent', () => {
  it('what is shown as heard is exactly what was interpreted, and the preview plate comes from it', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ23AB1023', ['oil_change'], 'G J two three A B one zero two three oil change')))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'G J two three A B one zero two three oil change', meta('en-IN'))
    expect(await screen.findByText('GJ 23 AB 1023')).toBeInTheDocument()
    expect(within(card()).getByText(quoted('G J two three A B one zero two three oil change'))).toBeInTheDocument()
    expect(mocks.interpret.mock.calls[0][0].transcript).toBe('G J two three A B one zero two three oil change')
    expect(card().getAttribute('data-utterance-id')).toBeTruthy()
  })

  it('a different vehicle number with new work never replaces the open job silently - the mechanic is asked', async () => {
    const jobA = draftOf('GJ05AB1234', ['brake_pad'], HI)
    mocks.interpret
      .mockResolvedValueOnce(res('draft', jobA))
      .mockResolvedValueOnce({ intent: 'conflict', draft: jobA, issues: [], can_confirm: true, speak: say, vehicle_number: 'GJ23AB1023' } as InterpretResponse)
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('hi-IN'))
    await screen.findByText('Job preview')

    const newJob = 'જી જે બે ત્રણ એ બી એક શૂન્ય બે ત્રણ ઓઇલ ચેન્જ'
    await record(user, newJob, meta('gu-IN'))
    expect(await screen.findByText(/different vehicle number/i)).toBeInTheDocument()
    expect(screen.getByText('GJ 23 AB 1023')).toBeInTheDocument() // the number that was heard is shown for the mechanic to check
    expect(screen.getAllByText('GJ 05 AB 1234').length).toBeGreaterThan(0) // the open job still shows ITS number, unchanged
    expect(within(card()).getByText(quoted(newJob))).toBeInTheDocument() // and the card shows what was actually just said
    expect(mocks.createJob).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /keep the current job/i }))
    expect(screen.queryByText(/different vehicle number/i)).not.toBeInTheDocument()
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(mocks.interpret).toHaveBeenCalledTimes(2) // keeping the job asked the server nothing and changed nothing
  })

  it('"start a new job from this" rebuilds the draft from what was just said (a fresh job, never merged)', async () => {
    const jobA = draftOf('GJ05AB1234', ['brake_pad'], HI)
    const jobB = draftOf('GJ23AB1023', ['oil_change'], GU)
    mocks.interpret
      .mockResolvedValueOnce(res('draft', jobA))
      .mockResolvedValueOnce({ intent: 'conflict', draft: jobA, issues: [], can_confirm: true, speak: say, vehicle_number: 'GJ23AB1023' } as InterpretResponse)
      .mockResolvedValueOnce(res('draft', jobB))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, HI, meta('hi-IN'))
    await screen.findByText('Job preview')
    await record(user, GU, meta('gu-IN'))
    await user.click(await screen.findByRole('button', { name: /start a new job from this/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(3))
    expect(mocks.interpret.mock.calls[2][0]).toMatchObject({ transcript: GU, stage: 'idle', draft: null })
    expect(await screen.findByText('GJ 23 AB 1023')).toBeInTheDocument()
    expect(screen.queryByText('GJ 05 AB 1234')).not.toBeInTheDocument()
    expect(within(card()).getByText(quoted(GU))).toBeInTheDocument()
    expect(mocks.createJob).not.toHaveBeenCalled() // still needs an explicit confirmation
  })

  it('an uncertain registration is never filled in: the number stays missing and Confirm stays disabled', async () => {
    const unclear = { ...draftOf('GJ05AB1234', ['oil_change'], 'Activa ten twenty three oil change'), vehicle_number: null }
    mocks.interpret.mockResolvedValue({ intent: 'draft', draft: unclear, issues: [{ code: 'missing_registration', severity: 'blocking', message: say }], can_confirm: false, speak: say, vehicle_number: null } as InterpretResponse)
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa ten twenty three oil change', meta('en-IN'))
    await screen.findByText('Job preview')
    expect(screen.getByRole('button', { name: /confirm & save/i })).toBeDisabled()
    expect(mocks.createJob).not.toHaveBeenCalled()
  })
})
