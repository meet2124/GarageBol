import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RECORDING_MS, transcribeBlob } from '../services/recorder'

// Real recorder + real api.transcribe; only the network boundary (fetch to GarageBol's own backend) is stubbed.
const blob = new Blob([new Uint8Array(2000)], { type: 'audio/webm;codecs=opus' })

const okBody = {
  status: 'ok', transcript: 'Activa ka front brake pad change karna hai', provider: 'sarvam', model: 'saaras:v4', mode: 'codemix',
  request_id: 'req-1', language_requested: 'auto', detected_language: 'hi-IN', language_probability: 0.97, confidence: null,
  duration_ms: 1200, warnings: [], proposed_corrections: [],
}
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

const run = async (language = 'auto' as const, opts: { durationMs?: number; notes?: string[] } = {}) => {
  const h = { onFinal: vi.fn(), onError: vi.fn(), onUploading: vi.fn() }
  await transcribeBlob(blob, language, h, () => false, opts)
  return h
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => vi.unstubAllGlobals())

describe('upload to the GarageBol backend', () => {
  it('posts the recording to /api/speech/transcribe only - never to Sarvam - and carries no credentials', async () => {
    fetchMock.mockReturnValue(reply(200, okBody))
    await run('auto', { durationMs: 4200 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/speech/transcribe')
    expect(init.method).toBe('POST')
    expect(init.headers).toBeUndefined() // no api-subscription-key / Authorization from the browser
    const form = init.body as FormData
    expect(form.get('language')).toBe('auto')
    expect(form.get('provider')).toBe('auto') // the server decides the engine (SPEECH_PROVIDER)
    expect(form.get('duration_ms')).toBe('4200')
    expect((form.get('audio') as File).name).toBe('recording.webm')
  })

  it('returns the transcript exactly as received, with engine metadata, and signals uploading first', async () => {
    fetchMock.mockReturnValue(reply(200, okBody))
    const h = await run('auto', { notes: ['stopped at limit'] })
    expect(h.onUploading).toHaveBeenCalledTimes(1)
    expect(h.onError).not.toHaveBeenCalled()
    const [text, meta] = h.onFinal.mock.calls[0]
    expect(text).toBe('Activa ka front brake pad change karna hai')
    expect(meta).toMatchObject({ provider: 'sarvam', model: 'saaras:v4', languageProbability: 0.97, detectedLanguage: 'hi-IN', audio: blob })
    expect(meta.warnings).toEqual(['stopped at limit'])
    const sentHash = (fetchMock.mock.calls[0][1].body as FormData).get('client_sha256')
    if (sentHash) expect(meta.recording.sha256).toBe(sentHash) // the hash shown to the user is the hash that was sent for verification
  })

  it('treats a 200 with an empty transcript as "no speech", not as success', async () => {
    fetchMock.mockReturnValue(reply(200, { ...okBody, transcript: '   ' }))
    const h = await run()
    expect(h.onFinal).not.toHaveBeenCalled()
    expect(h.onError).toHaveBeenCalledWith('no-speech', expect.stringMatching(/no speech/i))
  })
})

describe('failures are explicit and distinguishable', () => {
  const detail = (code: string, message: string) => ({ detail: { code, message } })
  it.each([
    [422, 'no_speech_detected', 'No speech was detected in the recording.', 'no-speech'],
    [413, 'audio_too_long', 'The recording is longer than 30 seconds.', 'too-long'],
    [429, 'rate_limited', 'The speech service is rate-limiting requests.', 'server-speech'],
    [503, 'missing_api_key', 'SARVAM_API_KEY is not set.', 'server-speech'],
    [502, 'invalid_api_key', 'The speech service rejected the API key.', 'server-speech'],
    [504, 'timeout', 'The speech service took too long to answer.', 'server-speech'],
  ])('HTTP %i %s -> %s with the real reason shown', async (status, code, message, kind) => {
    fetchMock.mockReturnValue(reply(status, detail(code, message)))
    const h = await run()
    expect(h.onFinal).not.toHaveBeenCalled()
    expect(h.onError).toHaveBeenCalledWith(kind, message) // never replaced by a generic "I did not understand"
  })

  it('a network failure keeps the recording retryable (kind backend)', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const h = await run()
    expect(h.onError).toHaveBeenCalledWith('backend', expect.stringMatching(/did not reach the server/i))
  })

  it('does not report anything after the user cancelled', async () => {
    fetchMock.mockReturnValue(reply(200, okBody))
    const h = { onFinal: vi.fn(), onError: vi.fn(), onUploading: vi.fn() }
    await transcribeBlob(blob, 'auto', h, () => true)
    expect(h.onFinal).not.toHaveBeenCalled()
  })
})

describe('recording limit', () => {
  it('stops before Sarvam\'s 30-second limit', () => expect(MAX_RECORDING_MS).toBeLessThan(30_000))
})
