import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CompositeTts, ServerTts, SERVER_VOICE_URI, type AudioLike, type ServerVoiceBackend, type TtsProvider, type TtsRequest, type TtsState, type VoiceOption } from '../services/tts'

/* Gujarati read-back through the server voice. Everything external is faked (the backend call, the <audio> element, the browser engine);
   the real ServerTts + CompositeTts logic runs. These tests prove routing, state handling and honesty - not how the voice sounds. */

const GU = 'તમારી એક્ટિવાનો નંબર GJ ૦૫ AB ૧૨૩૪ છે. શું આ સાચું છે?'
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

class FakeAudio implements AudioLike {
  onplaying: (() => void) | null = null
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  playError: string | null = null
  paused = false
  pauses = 0
  constructor(public url: string) { audios.push(this) }
  play() { if (this.playError) return Promise.reject(Object.assign(new Error('x'), { name: this.playError })); this.paused = false; queueMicrotask(() => this.onplaying?.()); return Promise.resolve() }
  pause() { this.paused = true; this.pauses++ }
}
let audios: FakeAudio[] = []

interface Pending { text: string; lang: string; pace: number | undefined; signal: AbortSignal; resolve: (b: Blob) => void; reject: (e: Error) => void }
let calls: Pending[] = []
let info = { available: true, reason: 'ok', languages: ['gu-IN'] }
let infoFails = false

const backend: ServerVoiceBackend = {
  info: () => (infoFails ? Promise.reject(new Error('down')) : Promise.resolve(info)),
  synthesize: (text, lang, pace, signal) => new Promise<Blob>((resolve, reject) => { calls.push({ text, lang, pace, signal, resolve, reject }) }),
}

class FakeBrowser implements TtsProvider {
  voices: VoiceOption[] = []
  speakCalls: TtsRequest[] = []
  stops = 0
  state: TtsState = { status: 'idle', key: null, lang: null, text: null, voiceName: null, issue: null, issueMessage: null, voicesReady: true }
  supported() { return true }
  voicesFor(lang: string) { return this.voices.filter((v) => v.lang.startsWith(lang.slice(0, 2))) }
  speak(r: TtsRequest) { this.speakCalls.push(r); return Promise.resolve('ended' as const) }
  pause() {} resume() {} stop() { this.stops++ } replay() { return Promise.resolve('ended' as const) } reset() {}
  subscribe() { return () => {} }
  getState = () => this.state
  dispose() {}
}

let browser: FakeBrowser
let server: ServerTts
let comp: CompositeTts
const wav = () => new Blob([new Uint8Array(2000)], { type: 'audio/wav' })
const urls = { create: vi.fn(() => 'blob:fake'), revoke: vi.fn() }

beforeEach(() => {
  audios = []; calls = []; infoFails = false
  info = { available: true, reason: 'ok', languages: ['gu-IN'] }
  urls.create.mockClear(); urls.revoke.mockClear()
  browser = new FakeBrowser()
  server = new ServerTts(backend, (u) => new FakeAudio(u), urls)
  comp = new CompositeTts(browser, server)
})

const gu = (key = 'k1', extra: Partial<TtsRequest> = {}): TtsRequest => ({ key, text: GU, lang: 'gu-IN', ...extra })

describe('routing: Gujarati goes to the server voice, Hindi and English stay on the browser', () => {
  it('Gujarati: one server request with the Gujarati text, loading -> speaking -> ended; the browser is never used', async () => {
    const p = comp.speak(gu('a', { rate: 0.95 }))
    await tick()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ text: GU, lang: 'gu-IN', pace: 0.95 })
    expect(comp.getState()).toMatchObject({ status: 'loading', lang: 'gu-IN', voiceName: expect.stringContaining('Sarvam') })
    calls[0].resolve(wav())
    await tick()
    expect(audios).toHaveLength(1)
    expect(comp.getState().status).toBe('speaking')
    audios[0].onended?.()
    expect(await p).toBe('ended')
    expect(comp.getState().status).toBe('idle')
    expect(browser.speakCalls).toHaveLength(0)
    expect(urls.revoke).toHaveBeenCalled() // the audio URL is released
  })

  it.each(['hi-IN', 'en-IN'] as const)('%s is spoken by the browser and nothing is sent to the server voice', async (lang) => {
    await comp.speak({ key: 'h', text: 'नमस्ते', lang })
    expect(browser.speakCalls).toHaveLength(1)
    expect(calls).toHaveLength(0)
  })

  it('the Gujarati voice appears in the voice list first, as an online voice', async () => {
    await server.loadInfo()
    browser.voices = [{ uri: 'dev-gu', name: 'Device Gujarati', lang: 'gu-IN', local: true }]
    expect(comp.voicesFor('gu-IN').map((v) => v.uri)).toEqual([SERVER_VOICE_URI, 'dev-gu'])
    expect(comp.voicesFor('hi-IN').map((v) => v.uri)).toEqual([]) // no Hindi voice is ever offered for Gujarati and vice versa
  })

  it('when the mechanic picked a Gujarati device voice, that voice is used and the server is not contacted', async () => {
    browser.voices = [{ uri: 'dev-gu', name: 'Device Gujarati', lang: 'gu-IN', local: true }]
    await comp.speak(gu('d', { voiceUri: 'dev-gu' }))
    expect(browser.speakCalls).toHaveLength(1)
    expect(calls).toHaveLength(0)
  })
})

describe('controls', () => {
  it('Pause and Resume act on the playing clip; Stop ends it and the controls return to idle', async () => {
    const p = comp.speak(gu('c1'))
    await tick(); calls[0].resolve(wav()); await tick()
    comp.pause()
    expect(audios[0].paused).toBe(true)
    expect(comp.getState().status).toBe('paused')
    comp.resume(); await tick()
    expect(comp.getState().status).toBe('speaking')
    comp.stop()
    expect(await p).toBe('stopped')
    expect(audios[0].paused).toBe(true)
    expect(comp.getState().status).toBe('idle')
  })

  it('Stop while the audio is still being generated cancels the request, and a late answer never plays', async () => {
    const p = comp.speak(gu('c2'))
    await tick()
    comp.stop()
    expect(calls[0].signal.aborted).toBe(true)
    expect(await p).toBe('stopped')
    calls[0].resolve(wav()) // arrives too late
    await tick()
    expect(audios).toHaveLength(0)
    expect(comp.getState().status).toBe('idle')
  })

  it('Replay speaks the same text again (a new request), even though the key was already spoken', async () => {
    const p = comp.speak(gu('r1'))
    await tick(); calls[0].resolve(wav()); await tick(); audios[0].onended?.(); await p
    const again = comp.speak(gu('r1')) // same key: not spoken twice
    expect(await again).toBe('duplicate')
    const r = comp.replay()
    await tick(); expect(calls).toHaveLength(2)
    calls[1].resolve(wav()); await tick(); audios[1].onended?.()
    expect(await r).toBe('ended')
  })

  it('empty text is never sent to the server', async () => {
    expect(await comp.speak(gu('e', { text: '   ' }))).toBe('ended')
    expect(calls).toHaveLength(0)
  })
})

describe('rapid consecutive requests', () => {
  it('a newer request cancels the older one; only the newest ever plays, even if the answers arrive out of order', async () => {
    const first = comp.speak(gu('x1', { text: 'પહેલું વાક્ય' }))
    await tick()
    const second = comp.speak(gu('x2', { text: 'બીજું વાક્ય' }))
    await tick()
    expect(calls[0].signal.aborted).toBe(true)
    expect(await first).toBe('stopped')
    calls[1].resolve(wav())
    calls[0].resolve(wav()) // the stale answer arrives after the new one
    await tick()
    expect(audios).toHaveLength(1) // never two clips
    expect(comp.getState().text).toBe('બીજું વાક્ય')
    audios[0].onended?.()
    expect(await second).toBe('ended')
  })

  it('switching from Gujarati to Hindi stops the Gujarati audio first', async () => {
    const g = comp.speak(gu('s1'))
    await tick(); calls[0].resolve(wav()); await tick()
    await comp.speak({ key: 's2', text: 'ठीक है', lang: 'hi-IN' })
    expect(await g).toBe('stopped')
    expect(audios[0].paused).toBe(true)
    expect(browser.speakCalls).toHaveLength(1)
  })
})

describe('failure and honesty', () => {
  it('a provider failure shows an honest message with the text still available - and never a Hindi voice', async () => {
    browser.voices = [{ uri: 'hi', name: 'Hindi Swara', lang: 'hi-IN', local: true }]
    const p = comp.speak(gu('f1'))
    await tick()
    calls[0].reject(Object.assign(new Error('The Gujarati voice service took too long to answer.'), { name: 'ApiError' }))
    expect(await p).toBe('failed')
    expect(comp.getState()).toMatchObject({ status: 'idle', issue: 'failed' })
    expect(comp.getState().issueMessage).toContain('took too long')
    expect(browser.speakCalls).toHaveLength(0) // no Hindi voice was used as a silent replacement
  })

  it('if the online voice fails but a Gujarati voice is installed, that Gujarati voice is used', async () => {
    browser.voices = [{ uri: 'dev-gu', name: 'Device Gujarati', lang: 'gu-IN', local: true }]
    const p = comp.speak(gu('f2'))
    await tick()
    calls[0].reject(new Error('boom'))
    expect(await p).toBe('ended')
    expect(browser.speakCalls).toHaveLength(1)
    expect(browser.speakCalls[0]).toMatchObject({ lang: 'gu-IN', force: true })
  })

  it('server voice unavailable and no Gujarati device voice: nothing is spoken, and the reason is stated', async () => {
    info = { available: false, reason: 'SARVAM_API_KEY is not set on the server.', languages: ['gu-IN'] }
    browser.voices = [{ uri: 'hi', name: 'Hindi Swara', lang: 'hi-IN', local: true }]
    expect(await comp.speak(gu('u1'))).toBe('no-voice')
    const s = comp.getState()
    expect(s.issue).toBe('no-voice')
    expect(s.issueMessage).toMatch(/SARVAM_API_KEY is not set/)
    expect(s.issueMessage).toMatch(/shown as text only/)
    expect(s.issueMessage).toMatch(/not be read with a different language/)
    expect(calls).toHaveLength(0)
    expect(browser.speakCalls).toHaveLength(0)
  })

  it('server voice unavailable but a Gujarati device voice exists: the device voice speaks', async () => {
    info = { available: false, reason: 'no key', languages: ['gu-IN'] }
    browser.voices = [{ uri: 'dev-gu', name: 'Device Gujarati', lang: 'gu-IN', local: true }]
    await comp.speak(gu('u2'))
    expect(browser.speakCalls).toHaveLength(1)
    expect(calls).toHaveLength(0)
  })

  it('an unreachable server means "unavailable", not a crash', async () => {
    infoFails = true
    expect(await comp.speak(gu('u3'))).toBe('no-voice')
    expect(comp.getState().issueMessage).toMatch(/could not be reached/)
  })

  it('autoplay blocked by the browser is reported as "press Play", not as a failure', async () => {
    const proto = FakeAudio.prototype.play
    FakeAudio.prototype.play = function () { return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) } // the browser refuses to start audio
    try {
      const q = comp.speak(gu('b1'))
      await tick(); calls[0].resolve(wav())
      expect(await q).toBe('blocked')
      expect(comp.getState().issueMessage).toMatch(/Press Play/)
      expect(comp.getState().issue).toBe('blocked')
    } finally {
      FakeAudio.prototype.play = proto
    }
  })

  it('a playback error is reported and the controls return to idle', async () => {
    const p = comp.speak(gu('pe'))
    await tick(); calls[0].resolve(wav()); await tick()
    audios[0].onerror?.()
    expect(await p).toBe('failed')
    expect(comp.getState().status).toBe('idle')
  })

  it('a missing API key on the server (503) surfaces the server message and the text remains', async () => {
    const p = comp.speak(gu('k503'))
    await tick()
    calls[0].reject(Object.assign(new Error('SARVAM_API_KEY is not set on the server.'), { name: 'ApiError' }))
    expect(await p).toBe('failed')
    expect(comp.getState().issueMessage).toContain('SARVAM_API_KEY is not set')
  })
})
