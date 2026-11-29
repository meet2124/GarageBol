import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeTts } from './fakeTts'
import { SettingsProvider } from '../hooks/useSettings'
import { resetVocabularyCache } from '../hooks/useVocabulary'
import { useVoiceJob } from '../hooks/useVoiceJob'
import VoicePage from '../pages/VoicePage'
import type { DraftJob, InterpretResponse, Issue, Job, MemoryRow, ProvidersResponse, VocabularySummary } from '../types'

// The whole Speak page runs for real. Mocked: GarageBol's API client, MediaRecorder capture and speech synthesis.
const mocks = vi.hoisted(() => ({
  interpret: vi.fn(), preview: vi.fn(), createJob: vi.fn(), corrections: vi.fn(async () => []), speechProviders: vi.fn(),
  rememberFromEdit: vi.fn(), remember: vi.fn(), forget: vi.fn(), vocabulary: vi.fn(),
  record: vi.fn(), listen: vi.fn(), transcribeBlob: vi.fn(), recordingSupported: vi.fn(() => true), supported: vi.fn(() => true),
}))
vi.mock('../services/api', async (orig) => ({
  ...(await orig<typeof import('../services/api')>()),
  api: {
    interpret: mocks.interpret, preview: mocks.preview, createJob: mocks.createJob, corrections: mocks.corrections, speechProviders: mocks.speechProviders,
    rememberFromEdit: mocks.rememberFromEdit, remember: mocks.remember, forget: mocks.forget, vocabulary: mocks.vocabulary,
  },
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
  providers: [{ ...base, id: 'browser', label: 'Browser speech' }, { ...base, id: 'sarvam', label: 'Sarvam saaras:v4 (server)', kind: 'cloud', server_side: true, supports_auto_detect: true, runs_on: 'Sarvam AI (third party)' }],
  server_transcription_available: true, default_provider: 'sarvam', languages: [], max_upload_bytes: 1, note: '',
}
const vocab: VocabularySummary = {
  version: 1, source: 'packaged', warnings: [], vehicles: [{ brand: 'Honda', model: 'Activa' }, { brand: 'TVS', model: 'Jupiter' }],
  parts: [{ key: 'spark_plug', en: 'Spark plug', hi: '', gu: '' }], services: [{ key: 'washing', en: 'Washing', hi: '', gu: '' }],
  complaints: [{ key: 'brake_problem', en: 'Brake problem', hi: '', gu: '' }], terms: [], known_mishearings: 0, confusions: [],
  keyterm_limits: { max_terms: 50, max_chars: 64 }, keyterms_sent_to_sarvam: ['Activa'],
}

const SPOKEN = 'Activa G J zero five A B one two three four brake pad change'
const say = { en: 'Activa. Brake pad. Correct?', hi: 'हिंदी', gu: 'ગુજરાતી' }
const msg = (en: string) => ({ en, hi: en, gu: en })
const CHECK: Issue = { code: 'check_registration', severity: 'warning', message: msg('Please check the vehicle number: GJ 05 AB 1234.') }
const draftOf = (plate: string | null, items: string[] = ['brake_pad']): DraftJob => ({
  vehicle_number: plate, vehicle_model: 'Activa', transcript: SPOKEN, language: 'hi-IN', status: 'draft', confirmed: false,
  items: items.map((k) => ({ key: k, name: k.replace('_', ' '), kind: 'part' as const, placement: null, quantity: 1, unit_price: null })),
})
const res = (intent: InterpretResponse['intent'], draft: DraftJob, issues: Issue[] = [], can = true): InterpretResponse => ({ intent, draft, issues, can_confirm: can, speak: say, vehicle_number: null })
const savedJob = { id: 9, job_number: 'GB-0009', vehicle_number: 'GJ05AB1234', vehicle_model: 'Activa', spoken_confirmation: null } as unknown as Job
const meta = (extra: object = {}) => ({ provider: 'sarvam', model: 'saaras:v4', mode: 'codemix', detectedLanguage: 'hi-IN', languageProbability: 0.9, languageSent: 'unknown', durationMs: 800, warnings: [], corrections: [], ...extra })
const memRow = (over: Partial<MemoryRow> = {}): MemoryRow => ({ id: 7, original: 'silensar', corrected: 'silencer', language: 'hi-IN', category: 'other', source: 'edit', active: true, use_count: 1, created_at: '', last_used_at: '', ...over })

type Handlers = Parameters<typeof import('../services/speech').listen>[1] & { onAudio?: (b: Blob, ms?: number) => void }
const recs: Handlers[] = []

const setup = (settings: object = {}) => {
  localStorage.setItem('garagebol.settings', JSON.stringify({ language: 'auto', provider: 'auto', speakReplies: false, autoListen: false, ...settings }))
  return render(<MemoryRouter><SettingsProvider><VoicePage /></SettingsProvider></MemoryRouter>)
}
const ready = () => screen.findByText(/Server transcription/)
async function record(user: ReturnType<typeof userEvent.setup>, text = SPOKEN, m: object = meta()) {
  await user.click(screen.getByRole('button', { name: /start listening/i }))
  const h = recs[recs.length - 1]
  await act(async () => { h.onActive(); h.onAudio?.(new Blob(['abc'], { type: 'audio/webm' }), 3000); h.onFinal(text, m as never) })
  return h
}
const confirmBtn = () => screen.getByRole('button', { name: /confirm & save/i })
const stepNow = () => within(screen.getByRole('list', { name: 'Job progress' })).getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step')?.textContent

beforeEach(() => {
  installFakeTts()
  vi.clearAllMocks()
  localStorage.clear()
  resetVocabularyCache()
  recs.length = 0
  mocks.speechProviders.mockResolvedValue(server)
  mocks.vocabulary.mockResolvedValue(vocab)
  mocks.corrections.mockResolvedValue([])
  mocks.preview.mockImplementation(async ({ draft }: { draft: DraftJob }) => ({ draft, issues: [], can_confirm: true, speak: say }))
  mocks.record.mockImplementation((_l: string, h: Handlers) => { recs.push(h); return { stop: vi.fn(), cancel: vi.fn() } })
  mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234')))
})

// ===================================================================================================================
describe('progress and state are always visible', () => {
  it('the stepper and the state badge follow the real stage', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    expect(stepNow()).toContain('Record')
    expect(screen.getByText('Ready to record')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /start listening/i }))
    await act(async () => recs[0].onActive())
    expect(await screen.findByText('Recording', { selector: 'span' })).toBeInTheDocument()
    await act(async () => recs[0].onUploading?.())
    expect(screen.getByText('Uploading & transcribing')).toBeInTheDocument()
    expect(stepNow()).toContain('Transcribe')

    await act(async () => { recs[0].onFinal(SPOKEN, meta() as never) })
    expect(await screen.findByText('Ready for confirmation')).toBeInTheDocument()
    expect(stepNow()).toContain('Confirm')
  })

  it('a draft with a blocking problem is "Needs correction" on the Review step', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf(null), [{ code: 'missing_registration', severity: 'blocking', message: msg('No number heard.') }], false))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa brake pad')
    expect(await screen.findByText('Needs correction')).toBeInTheDocument()
    expect(stepNow()).toContain('Review')
    expect(confirmBtn()).toBeDisabled()
  })

  it('the waveform shows the real microphone level, newest bar on the right', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await user.click(screen.getByRole('button', { name: /start listening/i }))
    await act(async () => recs[0].onActive())
    await act(async () => recs[0].onProgress?.(100, 0.2)) // real progress ticks arrive ~100 ms apart, one render each
    await act(async () => recs[0].onProgress?.(200, 0.8))
    const bars = [...screen.getByTestId('waveform').children] as HTMLElement[]
    expect(bars).toHaveLength(40)
    expect(parseFloat(bars[39].style.height)).toBe(100) // 0.8 * 1.5 is clamped
    expect(parseFloat(bars[38].style.height)).toBeCloseTo(30, 5) // 0.2 * 1.5
    expect(parseFloat(bars[0].style.height)).toBeCloseTo(10, 5) // untouched bars rest at the floor
  })

  it('technical details are tucked into a collapsed Diagnostics section; the card stays calm', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, SPOKEN, meta({ detectedLanguage: 'gu-IN' }))
    const card = await screen.findByTestId('heard-card')
    expect(within(card).getByText('Gujarati')).toBeInTheDocument() // discreet language chip
    expect(within(card).getByText('Sarvam')).toBeInTheDocument() // discreet engine chip
    const diag = within(card).getByText('Diagnostics').closest('details')!
    expect(diag).not.toHaveAttribute('open')
    expect(diag).toHaveTextContent('saaras:v4')
  })
})

// ===================================================================================================================
describe('vehicle-number check', () => {
  it('a number rebuilt from spoken words cannot be confirmed until the mechanic ticks it', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234'), [CHECK]))
    mocks.createJob.mockResolvedValue(savedJob)
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    expect(await screen.findByText(/I built this number from spoken words/)).toBeInTheDocument()
    expect(confirmBtn()).toBeDisabled()
    expect(screen.getByText(/Tick “The vehicle number is correct” to enable Confirm/)).toBeInTheDocument()
    expect(screen.queryAllByText(/Please check the vehicle number/)).toHaveLength(0) // the issue text is not repeated: the panel IS the question

    await user.click(screen.getByRole('checkbox', { name: /vehicle number is correct/i }))
    expect(screen.getByText('Vehicle number checked.')).toBeInTheDocument()
    expect(confirmBtn()).toBeEnabled()
    expect(mocks.createJob).not.toHaveBeenCalled() // ticking is not confirming
    await user.click(confirmBtn())
    await screen.findByText(/Job GB-0009 saved/)
    expect(mocks.createJob).toHaveBeenCalledTimes(1)
    expect(mocks.createJob.mock.calls[0][1].confirmed).toBe(true)
  })

  it('the tick belongs to that exact number: it survives replies about other things, and a different number must be checked again', async () => {
    mocks.interpret
      .mockResolvedValueOnce(res('draft', draftOf('GJ05AB1234'), [CHECK]))
      .mockResolvedValueOnce(res('update', draftOf('GJ05AB1234', ['brake_pad', 'oil_change']))) // reply: no check flag, same number
      .mockResolvedValueOnce(res('update', draftOf('GJ05AB9999'), [{ ...CHECK, message: msg('Please check GJ 05 AB 9999.') }])) // reply: a new spoken number
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    await user.click(await screen.findByRole('checkbox', { name: /vehicle number is correct/i }))

    await user.type(screen.getByLabelText(/type what you would have said/i), 'oil change bhi')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Vehicle number checked.')).toBeInTheDocument() // still acknowledged: same number

    await user.type(screen.getByLabelText(/type what you would have said/i), 'number GJ zero five AB nine nine nine nine')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(3))
    expect(await screen.findByRole('checkbox', { name: /vehicle number is correct/i })).not.toBeChecked() // new number: asked again
    expect(confirmBtn()).toBeDisabled()
  })

  it('the hook itself refuses to save an unchecked number, even if a stale handler fires confirm (defence in depth)', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234'), [CHECK]))
    mocks.createJob.mockResolvedValue(savedJob)
    const { result } = renderHook(() => useVoiceJob({ language: 'auto', provider: 'server', server, speakReplies: false, autoListen: false }))
    act(() => result.current.submitText(SPOKEN))
    await waitFor(() => expect(result.current.draft?.vehicle_number).toBe('GJ05AB1234'))
    expect(result.current.plateCheck).toEqual({ plate: 'GJ05AB1234', acknowledged: false })
    act(() => result.current.confirmByTap())
    act(() => result.current.confirmByTap())
    expect(mocks.createJob).not.toHaveBeenCalled() // nothing is saved until the number is acknowledged
    act(() => result.current.acknowledgePlate())
    await act(async () => result.current.confirmByTap())
    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledTimes(1))
  })

  it('a number written out in full needs no tick', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa GJ 05 AB 1234 brake pad')
    await screen.findByText('Job preview')
    expect(screen.queryByRole('checkbox', { name: /vehicle number is correct/i })).not.toBeInTheDocument()
    expect(confirmBtn()).toBeEnabled()
  })

  it('a spoken "yes" counts only when the read-back was spoken aloud; otherwise the tick is still required and nothing is saved', async () => {
    mocks.interpret
      .mockResolvedValueOnce(res('draft', draftOf('GJ05AB1234'), [CHECK]))
      .mockResolvedValueOnce(res('confirm', draftOf('GJ05AB1234'), [CHECK]))
    mocks.createJob.mockResolvedValue(savedJob)
    const user = userEvent.setup()
    setup({ speakReplies: false })
    await ready()
    await record(user)
    await screen.findByText('Job preview')
    await user.type(screen.getByLabelText(/type what you would have said/i), 'haan sahi hai')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Please check the vehicle number on screen/)
    expect(mocks.createJob).not.toHaveBeenCalled()
  })

  it('with spoken read-backs a spoken "yes" acknowledges the number and saves exactly once', async () => {
    mocks.interpret
      .mockResolvedValueOnce(res('draft', draftOf('GJ05AB1234'), [CHECK]))
      .mockResolvedValueOnce(res('confirm', draftOf('GJ05AB1234'), [CHECK]))
    mocks.createJob.mockResolvedValue(savedJob)
    const user = userEvent.setup()
    setup({ speakReplies: true })
    await ready()
    await record(user)
    await screen.findByText('Job preview')
    await user.type(screen.getByLabelText(/type what you would have said/i), 'haan sahi hai')
    await user.click(screen.getByRole('button', { name: /send text/i }))
    await screen.findByText(/Job GB-0009 saved/)
    expect(mocks.createJob).toHaveBeenCalledTimes(1)
  })

  it('hand-editing the number clears the check: the mechanic typed it themself', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234'), [CHECK]))
    mocks.preview.mockImplementation(async ({ draft }: { draft: DraftJob }) => ({ draft: { ...draft, vehicle_number: 'GJ05AB5678' }, issues: [], can_confirm: true, speak: say }))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    await screen.findByText(/I built this number from spoken words/)
    await user.click(screen.getByRole('button', { name: /edit number/i }))
    await user.click(screen.getByRole('button', { name: /apply & re-check/i }))
    await waitFor(() => expect(screen.queryByText(/I built this number from spoken words/)).not.toBeInTheDocument())
    expect(confirmBtn()).toBeEnabled()
  })
})

// ===================================================================================================================
describe('discarding needs a confirmation', () => {
  it('"Discard draft" asks first; Keep editing and Escape leave everything untouched', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    await screen.findByText('Job preview')

    await user.click(screen.getByRole('button', { name: /discard draft/i }))
    const dialog = screen.getByRole('dialog', { name: 'Discard this job?' })
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus() // the safe choice has focus
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Job preview')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /discard draft/i }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Job preview')).toBeInTheDocument()
    expect(localStorage.getItem('garagebol.draft')).not.toBeNull()
  })

  it('confirming the dialog removes the draft and the transcript; nothing was saved', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /discard draft/i }))
    await user.click(screen.getByRole('button', { name: 'Yes, discard' }))
    await waitFor(() => expect(screen.queryByText('Job preview')).not.toBeInTheDocument())
    expect(screen.queryByTestId('heard-card')).not.toBeInTheDocument()
    expect(localStorage.getItem('garagebol.draft')).toBeNull()
    expect(mocks.createJob).not.toHaveBeenCalled()
  })
})

// ===================================================================================================================
describe('job card', () => {
  it('shows the brand with the model, complaints and requested work apart, and never invents a price', async () => {
    mocks.interpret.mockResolvedValue(res('draft', { ...draftOf('GJ05AB1234', ['brake_pad']), items: [
      { key: 'brake_problem', name: 'Brake problem', kind: 'issue', placement: 'front', quantity: 1, unit_price: null },
      { key: 'brake_pad', name: 'Brake pad change', kind: 'part', placement: null, quantity: 2, unit_price: null },
    ] }))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    const card = (await screen.findByText('Job preview')).closest('section')!
    await waitFor(() => expect(card).toHaveTextContent('Honda Activa'))
    const [complaints, work] = within(card).getAllByRole('list').filter((l) => l.tagName === 'UL' && l.className.includes('divide-y'))
    expect(complaints).toHaveTextContent('Brake problem (front)')
    expect(work).toHaveTextContent('Brake pad change')
    expect(work).toHaveTextContent('× 2')
    expect(card).not.toHaveTextContent('₹') // no price was supplied, so none is shown
    expect(card).toHaveTextContent('Customer details are not collected')
    expect(card).toHaveTextContent('Nothing is estimated here')
  })

  it('"Add" offers complaints, parts and services from the vocabulary and re-validates on the server', async () => {
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user)
    await screen.findByText('Job preview')
    const select = await screen.findByLabelText('Add to this job')
    expect(within(select).getByRole('group', { name: 'Services' })).toBeInTheDocument()
    await user.selectOptions(select, 'labour|washing')
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1))
    const sent = mocks.preview.mock.calls[0][0].draft as DraftJob
    expect(sent.items.map((i) => i.key)).toEqual(['brake_pad', 'washing'])
    expect(sent.items[1]).toMatchObject({ name: 'Washing', kind: 'labour', quantity: 1, unit_price: null })
    expect(mocks.createJob).not.toHaveBeenCalled()
  })

  it('memory notes from the server are shown as information, not as errors', async () => {
    mocks.interpret.mockResolvedValue(res('draft', draftOf('GJ05AB1234'), [{ code: 'memory_correction', severity: 'warning', message: msg('Used your saved correction: “spark plag” → “spark plug”.') }]))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa GJ 05 AB 1234 spark plag')
    expect(await screen.findByText(/Used your saved correction/)).toBeInTheDocument()
    expect(confirmBtn()).toBeEnabled() // information, not a blocker
  })
})

// ===================================================================================================================
describe('correction memory is visible, undoable and never blocks', () => {
  it('editing the transcript remembers the changed phrase, says so, and Undo forgets it', async () => {
    mocks.rememberFromEdit.mockResolvedValue({ remembered: [memRow()], skipped: [] })
    mocks.forget.mockResolvedValue(undefined)
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa silensar kharab hai')
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /edit transcript/i }))
    const box = screen.getByRole('textbox', { name: /edit transcript/i })
    await user.clear(box)
    await user.type(box, 'Activa silencer kharab hai')
    await user.click(screen.getByRole('button', { name: /re-read this text/i }))

    await waitFor(() => expect(mocks.rememberFromEdit).toHaveBeenCalledTimes(1))
    expect(mocks.rememberFromEdit.mock.calls[0].slice(0, 2)).toEqual(['Activa silensar kharab hai', 'Activa silencer kharab hai'])
    const note = await screen.findByText('Remembered for next time')
    expect(note.closest('[role="status"]')).toHaveTextContent('“silensar” → “silencer”')
    expect(screen.getByTestId('heard-card')).toHaveTextContent('Activa silensar kharab hai') // the original transcript is untouched
    expect(mocks.interpret.mock.calls[1][0].transcript).toBe('Activa silencer kharab hai')

    await user.click(screen.getByRole('button', { name: /undo/i }))
    expect(mocks.forget).toHaveBeenCalledWith(7)
    await waitFor(() => expect(screen.queryByText('Remembered for next time')).not.toBeInTheDocument())
  })

  it('accepting a built-in suggestion remembers it; a suggestion that already came from memory is not saved again', async () => {
    mocks.remember.mockResolvedValue({ remembered: [memRow({ id: 8, original: 'break pad', corrected: 'brake pad', category: 'part' })], skipped: [] })
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'break pad change Activa GJ 05 AB 1234', meta({ corrections: [
      { heard: 'break pad', suggestion: 'brake pad', start: 0, end: 9, reason: 'x', source: 'builtin', category: 'part' },
      { heard: 'silensar', suggestion: 'silencer', start: 10, end: 18, reason: 'y', source: 'memory', category: 'other', memory_id: 3 },
    ] }))
    expect(await screen.findByText('your saved correction')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /use suggested wording/i }))
    await waitFor(() => expect(mocks.remember).toHaveBeenCalledTimes(1))
    expect(mocks.remember.mock.calls[0][0]).toEqual([{ original: 'break pad', corrected: 'brake pad' }]) // only the built-in one
    expect(await screen.findByText('Remembered for next time')).toBeInTheDocument()
  })

  it('if remembering fails the mechanic is not interrupted: the edited text is still re-read', async () => {
    mocks.rememberFromEdit.mockRejectedValue(new Error('server hiccup'))
    const user = userEvent.setup()
    setup()
    await ready()
    await record(user, 'Activa silensar')
    await screen.findByText('Job preview')
    await user.click(screen.getByRole('button', { name: /edit transcript/i }))
    const box = screen.getByRole('textbox', { name: /edit transcript/i })
    await user.clear(box)
    await user.type(box, 'Activa silencer')
    await user.click(screen.getByRole('button', { name: /re-read this text/i }))
    await waitFor(() => expect(mocks.interpret).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Remembered for next time')).not.toBeInTheDocument()
  })
})
