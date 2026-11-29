/**
 * Text-to-speech for GarageBol's spoken read-back. Speech RECOGNITION (Sarvam) and speech SYNTHESIS are separate systems;
 * this file is the second one. Hindi and English run on the device (browser SpeechSynthesis); Gujarati, which browsers often cannot
 * speak, runs on the server (Sarvam Bulbul) - both behind one small provider interface.
 *
 * Rules this implementation enforces (each has a test):
 *  - A voice is only ever used for ITS language. Gujarati text is spoken by a Gujarati voice or not spoken at all - never by an
 *    unrelated voice. When no suitable voice exists the state says so and the caller shows text and offers an explicit choice.
 *  - Voices load asynchronously: we wait for `voiceschanged` (and poll, because some engines never fire it) before deciding.
 *  - One utterance at a time: starting a new one cancels the old; the same `key` is never spoken twice unless forced (Replay).
 *  - Long text is spoken sentence by sentence (Chromium silently cuts long utterances).
 *  - Pause / resume / stop / replay, a watchdog for engines that never fire `end`, and a clean `dispose()`.
 */
import type { Language, LocalizedText } from '../types'
import { api } from './api'

/** loading: the utterance was handed to the engine but audio has not started yet (network voices take ~2 s). */
export type TtsStatus = 'idle' | 'loading' | 'speaking' | 'paused'
/** unsupported: no SpeechSynthesis. no-voice: nothing for this language. blocked: the browser wants a tap first. failed: the engine errored. */
export type TtsIssue = 'unsupported' | 'no-voice' | 'blocked' | 'failed' | null
export type TtsOutcome = 'ended' | 'stopped' | 'duplicate' | 'unsupported' | 'no-voice' | 'blocked' | 'failed'

export interface VoiceOption { uri: string; name: string; lang: string; local: boolean }

export interface TtsRequest {
  /** Identifies WHAT is spoken (e.g. the utterance id). The same key is not spoken again unless `force` is set. */
  key: string
  text: string
  lang: Language
  voiceUri?: string
  rate?: number
  force?: boolean
}

export interface TtsState {
  status: TtsStatus
  key: string | null
  lang: Language | null
  text: string | null
  voiceName: string | null
  issue: TtsIssue
  issueMessage: string | null
  /** True once the engine has reported any voices (they load asynchronously). */
  voicesReady: boolean
}

export interface TtsProvider {
  supported(): boolean
  voicesFor(lang: Language): VoiceOption[]
  speak(req: TtsRequest): Promise<TtsOutcome>
  pause(): void
  resume(): void
  stop(): void
  replay(): Promise<TtsOutcome>
  /** Forget what was spoken so the same key may be spoken again (a new job). */
  reset(): void
  subscribe(fn: () => void): () => void
  getState(): TtsState
  dispose(): void
}

// ------------------------------------------------------------------------------------------------ pure helpers
export const normLang = (s: string) => s.replace('_', '-').toLowerCase()

/** Voices that genuinely speak `lang`: an exact match first, then the same language with another region; within each, offline
 *  voices first (they work without internet). Never another language. */
export function voicesFor(lang: Language, all: VoiceOption[]): VoiceOption[] {
  const want = normLang(lang)
  const primary = want.split('-')[0]
  const offlineFirst = (a: VoiceOption, b: VoiceOption) => Number(b.local) - Number(a.local) // stable: equal voices keep their order
  const exact = all.filter((v) => normLang(v.lang) === want).sort(offlineFirst)
  const same = all.filter((v) => normLang(v.lang) !== want && normLang(v.lang).split('-')[0] === primary).sort(offlineFirst)
  return [...exact, ...same]
}

/** Split into sentences no longer than `max` characters (long utterances are cut off by some engines). */
export function splitSentences(text: string, max = 180): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().match(/[^.!?।]+[.!?।]*\s*/g) ?? []
  const out: string[] = []
  for (const p of parts) {
    let rest = p.trim()
    while (rest.length > max) {
      const cut = Math.max(rest.lastIndexOf(',', max), rest.lastIndexOf(' ', max))
      const at = cut > 40 ? cut : max
      out.push(rest.slice(0, at).trim())
      rest = rest.slice(at).replace(/^[, ]+/, '')
    }
    if (rest) out.push(rest)
  }
  return out
}

const SHORT: Record<Language, 'en' | 'hi' | 'gu'> = {
  'en-IN': 'en', 'hi-IN': 'hi', 'gu-IN': 'gu', 'mr-IN': 'en', 'bn-IN': 'en', 'ta-IN': 'en', 'te-IN': 'en', 'kn-IN': 'en', 'ml-IN': 'en', 'pa-IN': 'en',
}
/** What to say, and in which voice language, for a detected language: Hindi/Gujarati have translated read-backs, everything else is English. */
export function readbackPlan(lang: Language, text: LocalizedText): { lang: Language; text: string; short: 'en' | 'hi' | 'gu' } {
  const short = SHORT[lang] ?? 'en'
  return { lang: short === 'en' ? 'en-IN' : lang, text: text[short], short }
}

export const noVoiceMessage = (lang: Language) => {
  const name = lang === 'gu-IN' ? 'Gujarati' : lang === 'hi-IN' ? 'Hindi' : 'English'
  return `No ${name} voice is installed on this device or browser, so this reply is shown as text only. It will not be read with a different language's voice.`
}

// ------------------------------------------------------------------------------------------------ browser provider
type SynthGetter = () => SpeechSynthesis | undefined
const defaultSynth: SynthGetter = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined)

const RETRYABLE = new Set(['synthesis-failed', 'synthesis-unavailable', 'voice-unavailable', 'language-unavailable', 'network'])

const EMPTY: TtsState = { status: 'idle', key: null, lang: null, text: null, voiceName: null, issue: null, issueMessage: null, voicesReady: false }

export class BrowserTts implements TtsProvider {
  private state: TtsState = EMPTY
  private listeners = new Set<() => void>()
  private token = 0
  private last: TtsRequest | null = null
  private finish: ((o: TtsOutcome) => void) | null = null
  private watchdog: ReturnType<typeof setInterval> | null = null
  private poll: ReturnType<typeof setTimeout> | null = null
  private loadingSince = 0
  private hooked = false

  constructor(private synthOf: SynthGetter = defaultSynth) {}

  supported() { return !!this.synthOf() }
  getState = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); this.hookVoices(); return () => { this.listeners.delete(fn) } }

  private set(patch: Partial<TtsState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  private all(): VoiceOption[] {
    const synth = this.synthOf()
    if (!synth) return []
    return synth.getVoices().map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService }))
  }
  voicesFor = (lang: Language) => voicesFor(lang, this.all())

  /** Voices arrive late: listen for `voiceschanged` and poll for a few seconds (some engines never fire the event). */
  private hookVoices() {
    const synth = this.synthOf()
    if (!synth || this.hooked) return
    this.hooked = true
    const refresh = () => this.set({ voicesReady: this.all().length > 0 })
    synth.addEventListener?.('voiceschanged', refresh)
    refresh()
    let tries = 0
    const tick = () => {
      if (this.all().length > 0 || ++tries > 12) { refresh(); return }
      this.poll = setTimeout(tick, 250)
    }
    if (this.all().length === 0) this.poll = setTimeout(tick, 250)
  }

  private waitForVoices(ms: number): Promise<void> {
    this.hookVoices()
    if (this.all().length > 0) return Promise.resolve()
    return new Promise((resolve) => {
      const synth = this.synthOf()
      const done = () => { synth?.removeEventListener?.('voiceschanged', done); clearTimeout(t); resolve() }
      const t = setTimeout(done, ms)
      synth?.addEventListener?.('voiceschanged', done)
    })
  }

  private clearWatchdog() { if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null } }
  private end(outcome: TtsOutcome) {
    this.clearWatchdog()
    const f = this.finish
    this.finish = null
    f?.(outcome)
  }

  async speak(req: TtsRequest): Promise<TtsOutcome> {
    const synth = this.synthOf()
    if (!synth) {
      this.set({ issue: 'unsupported', issueMessage: 'This browser cannot speak. The reply is shown as text.', key: req.key, lang: req.lang, text: req.text })
      return 'unsupported'
    }
    if (!req.force && req.key === this.state.key && (this.state.status !== 'idle' || this.state.issue === null)) return 'duplicate' // already spoken / speaking: never twice
    await this.waitForVoices(900)
    const choices = voicesFor(req.lang, this.all())
    const voice = choices.find((v) => v.uri === req.voiceUri) ?? choices[0]
    // If this voice cannot synthesize (network voices fail), other voices of the SAME language are tried before giving up.
    const order = voice ? [voice, ...choices.filter((c) => c.uri !== voice.uri)] : []
    if (!voice) { // NEVER fall back to a voice of another language
      this.stopQuietly()
      this.set({ status: 'idle', key: req.key, lang: req.lang, text: req.text, voiceName: null, issue: 'no-voice', issueMessage: noVoiceMessage(req.lang), voicesReady: this.all().length > 0 })
      this.last = req
      return 'no-voice'
    }
    this.last = req
    const mine = ++this.token
    this.end('stopped') // whoever was waiting on the previous utterance is released
    synth.cancel()
    const chunks = splitSentences(req.text)
    this.loadingSince = Date.now()
    this.set({ status: chunks.length ? 'loading' : 'idle', key: req.key, lang: req.lang, text: req.text, voiceName: voice.name, issue: null, issueMessage: null })
    if (!chunks.length) return 'ended'
    return new Promise<TtsOutcome>((resolve) => {
      this.finish = resolve
      let i = 0
      let vi = 0 // index into `order`: which same-language voice is being used
      let failed: TtsOutcome | null = null
      const next = () => {
        if (mine !== this.token) return
        if (i >= chunks.length) {
          this.set({ status: 'idle' })
          this.end(failed ?? 'ended')
          return
        }
        const current = order[vi]
        const native = synth.getVoices().find((v) => v.voiceURI === current.uri)
        const u = new SpeechSynthesisUtterance(chunks[i++])
        u.lang = current.lang
        if (native) u.voice = native
        u.rate = req.rate ?? 0.95
        u.onstart = () => { if (mine === this.token) this.set({ status: 'speaking' }) }
        u.onend = () => next()
        u.onerror = (e) => {
          if (mine !== this.token) return
          const code = (e as SpeechSynthesisErrorEvent).error
          if (code === 'canceled' || code === 'interrupted') return
          if (RETRYABLE.has(code) && vi + 1 < order.length) { // this voice failed: another voice of the same language, same sentence
            vi++
            i = Math.max(0, i - 1)
            this.set({ voiceName: order[vi].name })
            next()
            return
          }
          const blocked = code === 'not-allowed'
          failed = blocked ? 'blocked' : 'failed'
          this.set({
            status: 'idle', issue: blocked ? 'blocked' : 'failed',
            issueMessage: blocked ? 'Your browser needs a tap before it will speak. Press Play to hear the reply.' : 'The voice stopped unexpectedly. Press Play to try again.',
          })
          this.end(failed)
        }
        synth.speak(u)
      }
      // Chromium drops an utterance that is spoken in the same tick as cancel(): wait a moment.
      setTimeout(() => { if (mine === this.token) next() }, 60)
      this.clearWatchdog()
      this.watchdog = setInterval(() => { // engines that never fire `end`: if nothing is speaking or queued any more, we are done
        if (mine !== this.token) return this.clearWatchdog()
        if (this.state.status === 'speaking' && !synth.speaking && !synth.pending && !synth.paused && i >= chunks.length) { this.set({ status: 'idle' }); this.end('ended') }
        if (this.state.status === 'loading' && !synth.speaking && !synth.pending && Date.now() - this.loadingSince > 4000) { // the engine took the text and never started
          failed = 'failed'
          this.set({ status: 'idle', issue: 'failed', issueMessage: 'The voice did not start. Press Play to try again.' })
          this.end('failed')
        }
      }, 400)
    })
  }

  pause() { const s = this.synthOf(); if (s && this.state.status === 'speaking') { s.pause(); this.set({ status: 'paused' }) } }
  resume() { const s = this.synthOf(); if (s && this.state.status === 'paused') { s.resume(); this.set({ status: 'speaking' }) } }

  private stopQuietly() { this.token++; this.synthOf()?.cancel(); this.end('stopped') }
  stop() {
    this.stopQuietly()
    if (this.state.status !== 'idle') this.set({ status: 'idle' })
  }
  replay(): Promise<TtsOutcome> { return this.last ? this.speak({ ...this.last, force: true }) : Promise.resolve('stopped') }

  /** Forget what was spoken, so the same key may be spoken again (e.g. after a new job starts). */
  reset() { this.stop(); this.last = null; this.state = { ...EMPTY, voicesReady: this.state.voicesReady }; this.listeners.forEach((l) => l()) }

  dispose() {
    this.stop()
    if (this.poll) clearTimeout(this.poll)
    this.clearWatchdog()
    this.listeners.clear()
  }
}

// ------------------------------------------------------------------------------------------------ server voice (Gujarati)
/** The backend's side of server speech: what it can speak, and the audio itself. Injected so tests never touch the network. */
export interface ServerVoiceBackend {
  info(): Promise<{ available: boolean; reason: string; languages: string[] }>
  synthesize(text: string, lang: Language, pace: number | undefined, signal: AbortSignal): Promise<Blob>
}
export interface AudioLike {
  onplaying: (() => void) | null
  onended: (() => void) | null
  onerror: (() => void) | null
  play(): Promise<void>
  pause(): void
}

/** Languages the app asks the server to speak. A browser cannot be relied on for these (Gujarati voices are often not installed). */
export const SERVER_LANGUAGES: Language[] = ['gu-IN']
export const SERVER_VOICE_URI = 'server:sarvam'
export const SERVER_VOICE_NAME = 'Sarvam Bulbul (online Gujarati voice)'

export const serverUnavailableMessage = (lang: Language, reason: string | null) =>
  `No ${lang === 'gu-IN' ? 'Gujarati' : 'matching'} voice is available: none is installed on this device, and the online Gujarati voice is not available${reason ? ` (${reason})` : ''}. ` +
  `The reply is shown as text only. It will not be read with a different language's voice.`

/**
 * Speaks through the backend (Sarvam Bulbul): fetch WAV audio, play it with an <audio> element. Same contract as the browser provider -
 * one utterance at a time, no repeats unless forced, loading/speaking/paused states, an honest issue when something fails.
 */
export class ServerTts implements TtsProvider {
  private state: TtsState = EMPTY
  private listeners = new Set<() => void>()
  private token = 0
  private last: TtsRequest | null = null
  private finish: ((o: TtsOutcome) => void) | null = null
  private abort: AbortController | null = null
  private audio: AudioLike | null = null
  private url: string | null = null
  private info: { available: boolean; reason: string; languages: string[] } | null = null
  private infoPromise: Promise<void> | null = null

  constructor(
    private backend: ServerVoiceBackend,
    private makeAudio: (url: string) => AudioLike = (u) => new Audio(u) as unknown as AudioLike,
    private urls: { create(b: Blob): string; revoke(u: string): void } = { create: (b) => URL.createObjectURL(b), revoke: (u) => URL.revokeObjectURL(u) },
  ) {}

  getState = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private set(patch: Partial<TtsState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((l) => l()) }

  /** Ask the backend once what it can speak. Any failure simply means "not available" (with the reason). */
  loadInfo(): Promise<void> {
    if (!this.infoPromise) {
      this.infoPromise = Promise.resolve()
        .then(() => this.backend.info())
        .then((i) => { this.info = i })
        .catch(() => { this.info = { available: false, reason: 'the server could not be reached', languages: [] } })
        .then(() => this.listeners.forEach((l) => l()))
    }
    return this.infoPromise
  }
  infoLoaded = () => this.info !== null
  handles = (lang: Language) => !!this.info?.available && this.info.languages.includes(lang)
  reason = () => (this.info && !this.info.available ? this.info.reason : null)

  supported() { return !!this.info?.available }
  voicesFor = (lang: Language): VoiceOption[] => (this.handles(lang) ? [{ uri: SERVER_VOICE_URI, name: SERVER_VOICE_NAME, lang, local: false }] : [])

  private end(o: TtsOutcome) { const f = this.finish; this.finish = null; f?.(o) }
  private release() {
    this.abort?.abort(); this.abort = null
    if (this.audio) { this.audio.onplaying = this.audio.onended = this.audio.onerror = null; this.audio.pause(); this.audio = null }
    if (this.url) { this.urls.revoke(this.url); this.url = null }
  }

  async speak(req: TtsRequest): Promise<TtsOutcome> {
    if (!req.force && req.key === this.state.key && (this.state.status !== 'idle' || this.state.issue === null)) return 'duplicate'
    if (!req.text.trim()) return 'ended' // nothing to say: never ask the server for it
    await this.loadInfo()
    this.last = req
    if (!this.handles(req.lang)) {
      this.token++; this.release(); this.end('stopped')
      this.set({ status: 'idle', key: req.key, lang: req.lang, text: req.text, voiceName: null, issue: 'no-voice', issueMessage: serverUnavailableMessage(req.lang, this.reason()), voicesReady: true })
      return 'no-voice'
    }
    const mine = ++this.token
    this.end('stopped') // whoever waited on the previous clip is released
    this.release() // cancels an in-flight request and any playing audio: never two at once
    this.set({ status: 'loading', key: req.key, lang: req.lang, text: req.text, voiceName: SERVER_VOICE_NAME, issue: null, issueMessage: null, voicesReady: true })
    return new Promise<TtsOutcome>((resolve) => {
      this.finish = resolve
      const fail = (issue: 'failed' | 'blocked', message: string) => {
        if (mine !== this.token) return
        this.release()
        this.set({ status: 'idle', issue, issueMessage: message })
        this.end(issue)
      }
      const ctl = new AbortController()
      this.abort = ctl
      this.backend.synthesize(req.text, req.lang, req.rate, ctl.signal).then((blob) => {
        if (mine !== this.token) return
        const audio = this.makeAudio((this.url = this.urls.create(blob)))
        this.audio = audio
        audio.onplaying = () => { if (mine === this.token) this.set({ status: 'speaking' }) }
        audio.onended = () => { if (mine !== this.token) return; this.release(); this.set({ status: 'idle' }); this.end('ended') }
        audio.onerror = () => fail('failed', 'The Gujarati audio could not be played. Press Play to try again.')
        audio.play().catch((e: Error) => {
          if (e?.name === 'AbortError') return
          if (e?.name === 'NotAllowedError') fail('blocked', 'Your browser needs a tap before it will play audio. Press Play to hear the reply.')
          else fail('failed', 'The Gujarati audio could not be played. Press Play to try again.')
        })
      }).catch((e: Error) => {
        if (e?.name === 'AbortError' || mine !== this.token) return
        fail('failed', `${e?.message || 'The Gujarati voice service failed.'} The reply is shown as text.`)
      })
    })
  }

  pause() { if (this.audio && this.state.status === 'speaking') { this.audio.pause(); this.set({ status: 'paused' }) } }
  resume() { if (this.audio && this.state.status === 'paused') { void this.audio.play().then(() => this.set({ status: 'speaking' })).catch(() => undefined) } }
  stop() { this.token++; this.release(); this.end('stopped'); if (this.state.status !== 'idle') this.set({ status: 'idle' }) }
  replay(): Promise<TtsOutcome> { return this.last ? this.speak({ ...this.last, force: true }) : Promise.resolve('stopped') }
  reset() { this.stop(); this.last = null; this.state = { ...EMPTY, voicesReady: this.state.voicesReady }; this.listeners.forEach((l) => l()) }
  dispose() { this.stop(); this.listeners.clear() }
}

// ------------------------------------------------------------------------------------------------ router: which engine speaks what
/**
 * Hindi and English go to the browser's own voices, exactly as before. Gujarati goes to the server voice (Sarvam Bulbul) unless the
 * mechanic picked an installed Gujarati device voice; if the server voice fails and a Gujarati device voice exists, that is tried.
 * It never speaks one language with another language's voice, and it never sends Hindi/English text to the server voice.
 */
export class CompositeTts implements TtsProvider {
  private active: TtsProvider
  private last: TtsRequest | null = null
  private memo: { src: TtsState; loaded: boolean; out: TtsState } | null = null

  constructor(private browser: TtsProvider, private server: ServerTts) { this.active = browser }

  supported() { return this.browser.supported() || this.server.supported() }
  voicesFor(lang: Language): VoiceOption[] { return [...this.server.voicesFor(lang), ...this.browser.voicesFor(lang)] }

  getState = (): TtsState => {
    const src = this.active.getState()
    const loaded = this.server.infoLoaded()
    if (!this.memo || this.memo.src !== src || this.memo.loaded !== loaded) {
      // "voices ready" also waits for the server's answer, so the panel never claims "no Gujarati voice" before it knows
      this.memo = { src, loaded, out: src.voicesReady && loaded === src.voicesReady ? src : { ...src, voicesReady: src.voicesReady && loaded } }
    }
    return this.memo.out
  }
  subscribe = (fn: () => void) => {
    const a = this.browser.subscribe(fn)
    const b = this.server.subscribe(fn)
    void this.server.loadInfo()
    return () => { a(); b() }
  }

  async speak(req: TtsRequest): Promise<TtsOutcome> {
    this.last = req
    if (SERVER_LANGUAGES.includes(req.lang)) {
      await this.server.loadInfo()
      const browserVoices = this.browser.voicesFor(req.lang)
      const deviceVoiceChosen = !!req.voiceUri && req.voiceUri !== SERVER_VOICE_URI && browserVoices.some((v) => v.uri === req.voiceUri)
      if (this.server.handles(req.lang) && !deviceVoiceChosen) {
        this.browser.stop()
        this.active = this.server
        const out = await this.server.speak(req)
        if (out === 'failed' && browserVoices.length) { // the online voice failed: a Gujarati voice on this device is still Gujarati
          this.active = this.browser
          return this.browser.speak({ ...req, voiceUri: undefined, force: true })
        }
        return out
      }
      if (!browserVoices.length) { this.browser.stop(); this.active = this.server; return this.server.speak(req) } // nothing can speak it: say so, with the reason
    }
    this.server.stop()
    this.active = this.browser
    return this.browser.speak(req)
  }

  pause() { this.active.pause() }
  resume() { this.active.resume() }
  stop() { this.browser.stop(); this.server.stop() }
  replay(): Promise<TtsOutcome> { return this.last ? this.speak({ ...this.last, force: true }) : Promise.resolve('stopped') }
  reset() { this.last = null; this.browser.reset(); this.server.reset(); this.active = this.browser }
  dispose() { this.browser.dispose(); this.server.dispose() }
}

const serverBackend: ServerVoiceBackend = {
  info: () => (typeof api.ttsInfo === 'function' ? api.ttsInfo() : Promise.reject(new Error('no api'))),
  synthesize: (text, lang, pace, signal) => api.synthesize(text, lang, pace, signal),
}

/** The app-wide provider. Swap with `setTtsProvider` (tests). */
export let tts: TtsProvider = new CompositeTts(new BrowserTts(), new ServerTts(serverBackend))
export const setTtsProvider = (p: TtsProvider) => { tts = p }
