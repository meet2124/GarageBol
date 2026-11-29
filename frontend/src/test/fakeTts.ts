import { vi } from 'vitest'
import type { Language } from '../types'
import { setTtsProvider, type TtsOutcome, type TtsProvider, type TtsRequest, type TtsState, type VoiceOption } from '../services/tts'

const voice = (lang: string, name: string): VoiceOption => ({ uri: `uri:${name}`, name, lang, local: true })

/** A stand-in voice for tests: records everything that would be spoken and lets a test choose the outcome. */
export class FakeTts implements TtsProvider {
  spoken: TtsRequest[] = []
  outcome: TtsOutcome = 'ended'
  voices: Record<string, VoiceOption[]> = { 'hi-IN': [voice('hi-IN', 'Hindi Voice')], 'en-IN': [voice('en-IN', 'English Voice')], 'gu-IN': [] }
  stop = vi.fn(() => { this.set({ status: 'idle' }) })
  pause = vi.fn(() => { this.set({ status: 'paused' }) })
  resume = vi.fn(() => { this.set({ status: 'speaking' }) })
  private state: TtsState = { status: 'idle', key: null, lang: null, text: null, voiceName: null, issue: null, issueMessage: null, voicesReady: true }
  private listeners = new Set<() => void>()

  private set(p: Partial<TtsState>) { this.state = { ...this.state, ...p }; this.listeners.forEach((l) => l()) }
  supported() { return true }
  voicesFor(lang: Language) { return this.voices[lang] ?? [] }
  async speak(req: TtsRequest): Promise<TtsOutcome> {
    this.spoken.push(req)
    if (this.outcome === 'no-voice') this.set({ key: req.key, lang: req.lang, text: req.text, issue: 'no-voice', issueMessage: 'No voice installed.' })
    else this.set({ key: req.key, lang: req.lang, text: req.text, voiceName: 'Test Voice', issue: null, issueMessage: null, status: 'idle' })
    return this.outcome
  }
  replay() { return this.spoken.length ? this.speak({ ...this.spoken[this.spoken.length - 1], force: true }) : Promise.resolve('stopped' as TtsOutcome) }
  reset() { this.spoken = []; this.set({ key: null, text: null, issue: null, status: 'idle' }) }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getState = () => this.state
  dispose() { this.listeners.clear() }
  /** Put the engine into a state, e.g. mid-speech, so the controls can be tested. */
  force(p: Partial<TtsState>) { this.set(p) }
}

/** Install a fresh fake as the app's voice. Call in beforeEach. */
export function installFakeTts(): FakeTts {
  const f = new FakeTts()
  setTtsProvider(f)
  return f
}
