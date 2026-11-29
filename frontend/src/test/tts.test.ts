import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserTts, noVoiceMessage, readbackPlan, splitSentences, voicesFor, type VoiceOption } from '../services/tts'

// A faithful stand-in for the browser's SpeechSynthesis: voices that can arrive late, one utterance at a time,
// events fired by the test the way the engine would fire them.
class FakeUtterance {
  text: string
  lang = ''
  voice: { voiceURI: string } | null = null
  rate = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  constructor(text: string) { this.text = text }
}

class FakeSynth {
  voices: { voiceURI: string; name: string; lang: string; localService: boolean }[] = []
  utterances: FakeUtterance[] = []
  speaking = false
  pending = false
  autoStart = true // false = a network voice that is slow to begin
  paused = false
  cancels = 0
  private listeners: Record<string, Set<() => void>> = {}
  getVoices() { return this.voices }
  addEventListener(t: string, fn: () => void) { (this.listeners[t] ??= new Set()).add(fn) }
  removeEventListener(t: string, fn: () => void) { this.listeners[t]?.delete(fn) }
  fire(t: string) { this.listeners[t]?.forEach((f) => f()) }
  speak(u: FakeUtterance) { this.utterances.push(u); this.speaking = true; if (this.autoStart) queueMicrotask(() => u.onstart?.()) }
  start(i = this.utterances.length - 1) { this.utterances[i].onstart?.() }
  cancel() { this.cancels++; this.speaking = false; this.paused = false }
  pause() { this.paused = true }
  resume() { this.paused = false }
  /** The engine finished the utterance it was speaking. */
  finish(i = this.utterances.length - 1) { this.speaking = false; this.utterances[i].onend?.() }
  fail(error: string, i = this.utterances.length - 1) { this.utterances[i].onerror?.({ error }) }
  get last() { return this.utterances[this.utterances.length - 1] }
}

const v = (lang: string, name = `${lang} voice`) => ({ voiceURI: `uri:${name}`, name, lang, localService: true })
let synth: FakeSynth
let tts: BrowserTts
const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  synth = new FakeSynth()
  synth.voices = [v('hi-IN', 'Hindi Neerja'), v('en-IN', 'English Ravi'), v('en-US', 'English US')]
  tts = new BrowserTts(() => synth as unknown as SpeechSynthesis)
})
afterEach(() => { tts.dispose(); vi.useRealTimers(); vi.unstubAllGlobals() })

/** Speak and let the 60 ms "after cancel" pause elapse; returns the pending outcome. */
async function start(req: Parameters<BrowserTts['speak']>[0]) {
  const p = tts.speak(req)
  await tick(1000)
  return p
}

// ===================================================================================================================
describe('voice matching never crosses languages', () => {
  const all: VoiceOption[] = [
    { uri: 'a', name: 'A', lang: 'hi_IN', local: true }, { uri: 'b', name: 'B', lang: 'en-US', local: true }, { uri: 'c', name: 'C', lang: 'en-IN', local: false },
    { uri: 'd', name: 'D', lang: 'hi-IN', local: false }, { uri: 'e', name: 'E', lang: 'mr-IN', local: true },
  ]
  it('exact region first, then the same language in another region, normalising "_" and case', () => {
    expect(voicesFor('hi-IN', all).map((x) => x.uri)).toEqual(['a', 'd'])
    expect(voicesFor('en-IN', all).map((x) => x.uri)).toEqual(['c', 'b'])
  })
  it('a language with no voice gets NO voice - Gujarati text is never given a Hindi, English or Marathi one', () => {
    expect(voicesFor('gu-IN', all)).toEqual([])
    expect(voicesFor('gu-IN', [{ uri: 'x', name: 'X', lang: 'guj-IN', local: true }])).toEqual([]) // not even a near-miss tag
  })
})

describe('what is said, and how it is cut up', () => {
  it('Hindi and Gujarati replies are spoken in their own language, everything else in English', () => {
    const t = { en: 'English text.', hi: 'हिंदी पाठ।', gu: 'ગુજરાતી લખાણ.' }
    expect(readbackPlan('hi-IN', t)).toEqual({ lang: 'hi-IN', text: 'हिंदी पाठ।', short: 'hi' })
    expect(readbackPlan('gu-IN', t)).toEqual({ lang: 'gu-IN', text: 'ગુજરાતી લખાણ.', short: 'gu' })
    expect(readbackPlan('en-IN', t)).toEqual({ lang: 'en-IN', text: 'English text.', short: 'en' })
    expect(readbackPlan('mr-IN', t)).toEqual({ lang: 'en-IN', text: 'English text.', short: 'en' }) // no Marathi read-back: English, in an English voice
  })
  it('splits on sentence ends (including the Devanagari danda) and never exceeds the limit', () => {
    expect(splitSentences('आपकी गाड़ी का नंबर GJ है। ब्रेक की समस्या। क्या यह सही है?')).toEqual(['आपकी गाड़ी का नंबर GJ है।', 'ब्रेक की समस्या।', 'क्या यह सही है?'])
    const long = `${'word '.repeat(80)}.`
    const parts = splitSentences(long, 100)
    expect(parts.length).toBeGreaterThan(3)
    expect(parts.every((p) => p.length <= 100)).toBe(true)
    expect(parts.join(' ').replace(/\s+/g, ' ')).toContain('word word')
    expect(splitSentences('   ')).toEqual([])
  })
})

// ===================================================================================================================
describe('speaking', () => {
  it('speaks with a voice made for the language, at the chosen speed', async () => {
    const p = start({ key: 'k1', text: 'नमस्ते।', lang: 'hi-IN', rate: 0.8 })
    await tick(1000)
    expect(synth.utterances).toHaveLength(1)
    expect(synth.last).toMatchObject({ text: 'नमस्ते।', lang: 'hi-IN', rate: 0.8 })
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Neerja')
    expect(tts.getState()).toMatchObject({ status: 'speaking', key: 'k1', lang: 'hi-IN', voiceName: 'Hindi Neerja', issue: null })
    synth.finish()
    expect(await p).toBe('ended')
    expect(tts.getState().status).toBe('idle')
  })

  it('honours a chosen voice, and ignores a chosen voice that belongs to another language', async () => {
    synth.voices.push(v('hi-IN', 'Hindi Madhur'))
    const a = start({ key: 'a', text: 'ठीक है।', lang: 'hi-IN', voiceUri: 'uri:Hindi Madhur' })
    await tick(1000)
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Madhur')
    synth.finish(); await a
    const b = start({ key: 'b', text: 'ठीक है।', lang: 'hi-IN', voiceUri: 'uri:English Ravi' }) // an English voice is not a Hindi voice
    await tick(1000)
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Neerja')
    synth.finish(); await b
  })

  it('waits for voices that load late (voiceschanged) before deciding', async () => {
    synth.voices = []
    const p = tts.speak({ key: 'late', text: 'नमस्ते।', lang: 'hi-IN' })
    await tick(300)
    expect(synth.utterances).toHaveLength(0) // still waiting - not giving up and not speaking with a default voice
    synth.voices = [v('hi-IN', 'Hindi Late')]
    synth.fire('voiceschanged')
    await tick(200)
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Late')
    synth.finish()
    expect(await p).toBe('ended')
  })

  it('polls for voices even if the engine never fires voiceschanged', async () => {
    synth.voices = []
    tts.subscribe(() => undefined)
    await tick(100)
    expect(tts.getState().voicesReady).toBe(false)
    synth.voices = [v('hi-IN')]
    await tick(600) // the poll notices without any event
    expect(tts.getState().voicesReady).toBe(true)
  })

  it('offline voices are preferred (they work without internet), within the same language', async () => {
    synth.voices = [{ ...v('hi-IN', 'Hindi Online'), localService: false }, v('hi-IN', 'Hindi Offline')]
    const p = start({ key: 'off', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Offline')
    synth.finish(); await p
  })

  it('if a voice cannot synthesize, another voice of the SAME language is tried on the same sentence', async () => {
    synth.voices = [v('hi-IN', 'Hindi One'), v('hi-IN', 'Hindi Two'), v('en-IN', 'English Ravi')]
    const p = start({ key: 'retry', text: 'पहला वाक्य। दूसरा वाक्य।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi One')
    synth.fail('synthesis-failed')
    await tick(10)
    expect(synth.utterances).toHaveLength(2)
    expect(synth.last).toMatchObject({ text: 'पहला वाक्य।' }) // the same sentence again - nothing skipped
    expect(synth.last.voice?.voiceURI).toBe('uri:Hindi Two')
    expect(tts.getState()).toMatchObject({ voiceName: 'Hindi Two', issue: null })
    synth.finish(); await tick(10)
    expect(synth.last.text).toBe('दूसरा वाक्य।')
    synth.finish()
    expect(await p).toBe('ended')
  })

  it('it never retries with a voice of another language - when the same-language voices are exhausted it reports failure', async () => {
    synth.voices = [v('hi-IN', 'Hindi One'), v('en-IN', 'English Ravi')]
    const p = start({ key: 'retry2', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.fail('synthesis-failed')
    expect(await p).toBe('failed')
    expect(synth.utterances).toHaveLength(1) // the English voice was never tried
    expect(tts.getState()).toMatchObject({ issue: 'failed' })
  })

  it('a blocked-autoplay error is not "retried" with other voices (it needs a tap, not another voice)', async () => {
    synth.voices = [v('hi-IN', 'Hindi One'), v('hi-IN', 'Hindi Two')]
    const p = start({ key: 'blk', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.fail('not-allowed')
    expect(await p).toBe('blocked')
    expect(synth.utterances).toHaveLength(1)
  })

  it('NO Gujarati voice: it does not speak at all, says so, and never uses the Hindi/English voice instead', async () => {
    const outcome = await start({ key: 'gu', text: 'તમારી ગાડીનો નંબર.', lang: 'gu-IN' })
    expect(outcome).toBe('no-voice')
    expect(synth.utterances).toHaveLength(0) // hi-IN and en-IN voices exist, and neither was used
    const s = tts.getState()
    expect(s).toMatchObject({ status: 'idle', issue: 'no-voice', lang: 'gu-IN', voiceName: null })
    expect(s.issueMessage).toBe(noVoiceMessage('gu-IN'))
    expect(s.issueMessage).toMatch(/No Gujarati voice/)
    expect(s.issueMessage).toMatch(/will not be read with a different language/)
  })

  it('a Gujarati voice, when one exists, is used', async () => {
    synth.voices.push(v('gu-IN', 'Gujarati Dhwani'))
    const p = start({ key: 'gu', text: 'તમારી ગાડી.', lang: 'gu-IN' })
    await tick(1000)
    expect(synth.last).toMatchObject({ lang: 'gu-IN' })
    expect(synth.last.voice?.voiceURI).toBe('uri:Gujarati Dhwani')
    synth.finish(); expect(await p).toBe('ended')
  })

  it('browsers without SpeechSynthesis report it plainly', async () => {
    const none = new BrowserTts(() => undefined)
    expect(none.supported()).toBe(false)
    expect(await none.speak({ key: 'x', text: 'hello', lang: 'en-IN' })).toBe('unsupported')
    expect(none.getState()).toMatchObject({ issue: 'unsupported', status: 'idle' })
    expect(none.getState().issueMessage).toMatch(/cannot speak/)
    none.pause(); none.resume(); none.stop() // all harmless
  })
})

// ===================================================================================================================
describe('one voice at a time, never twice', () => {
  it('the same key is spoken once even if asked again (a re-render must not repeat it); Replay forces it', async () => {
    const first = start({ key: 'job-1', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    expect(await tts.speak({ key: 'job-1', text: 'ठीक है।', lang: 'hi-IN' })).toBe('duplicate') // while speaking
    synth.finish(); await first
    expect(await tts.speak({ key: 'job-1', text: 'ठीक है।', lang: 'hi-IN' })).toBe('duplicate') // after it finished
    expect(synth.utterances).toHaveLength(1)
    const again = tts.replay()
    await tick(1000)
    expect(synth.utterances).toHaveLength(2)
    synth.finish(); expect(await again).toBe('ended')
  })

  it('a new utterance cancels the old one: nothing overlaps and the old waiter is released', async () => {
    const a = start({ key: 'a', text: 'पहला।', lang: 'hi-IN' })
    await tick(1000)
    const cancelsBefore = synth.cancels
    const b = start({ key: 'b', text: 'दूसरा।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.cancels).toBeGreaterThan(cancelsBefore)
    expect(await a).toBe('stopped')
    expect(synth.last.text).toBe('दूसरा।')
    expect(tts.getState().key).toBe('b')
    synth.finish(); expect(await b).toBe('ended')
  })

  it('long text is spoken sentence by sentence, each only after the previous one finished', async () => {
    const p = start({ key: 'long', text: 'पहला वाक्य। दूसरा वाक्य। तीसरा वाक्य।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.utterances.map((u) => u.text)).toEqual(['पहला वाक्य।'])
    synth.finish(); await tick(10)
    expect(synth.utterances.map((u) => u.text)).toEqual(['पहला वाक्य।', 'दूसरा वाक्य।'])
    synth.finish(); await tick(10)
    synth.finish()
    expect(await p).toBe('ended')
    expect(synth.utterances).toHaveLength(3)
    expect(tts.getState().status).toBe('idle')
  })
})

// ===================================================================================================================
describe('controls', () => {
  it('pause, resume and stop change what the engine is doing and what the state says', async () => {
    const p = start({ key: 'c', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    tts.pause()
    expect(synth.paused).toBe(true)
    expect(tts.getState().status).toBe('paused')
    tts.resume()
    expect(synth.paused).toBe(false)
    expect(tts.getState().status).toBe('speaking')
    tts.stop()
    expect(synth.speaking).toBe(false)
    expect(tts.getState().status).toBe('idle')
    expect(await p).toBe('stopped')
  })

  it('pause and resume are no-ops when nothing is playing', () => {
    tts.pause(); tts.resume()
    expect(synth.paused).toBe(false)
    expect(tts.getState().status).toBe('idle')
  })

  it('subscribers are told about every change and can unsubscribe', async () => {
    const seen: string[] = []
    const off = tts.subscribe(() => seen.push(tts.getState().status))
    const p = start({ key: 'sub', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.finish(); await p
    expect(seen).toContain('speaking')
    expect(seen[seen.length - 1]).toBe('idle')
    off()
    const n = seen.length
    tts.stop()
    expect(seen.length).toBe(n)
  })
})

// ===================================================================================================================
describe('failures are reported honestly', () => {
  it('a browser that wants a tap first ("not-allowed") says so, and Play can retry', async () => {
    const p = start({ key: 'b', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.fail('not-allowed')
    expect(await p).toBe('blocked')
    expect(tts.getState()).toMatchObject({ issue: 'blocked', status: 'idle' })
    expect(tts.getState().issueMessage).toMatch(/Press Play/)
    const retry = tts.replay()
    await tick(1000)
    expect(tts.getState().issue).toBeNull()
    synth.finish(); expect(await retry).toBe('ended')
  })

  it('an engine error is reported; "canceled" and "interrupted" are not errors', async () => {
    const p = start({ key: 'e', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.fail('canceled'); synth.fail('interrupted')
    expect(tts.getState().issue).toBeNull()
    synth.fail('synthesis-failed')
    expect(await p).toBe('failed')
    expect(tts.getState()).toMatchObject({ issue: 'failed' })
  })

  it('an engine that never fires "end" is not left hanging: when nothing is speaking or queued the speech is over', async () => {
    const p = start({ key: 'w', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    expect(tts.getState().status).toBe('speaking')
    synth.speaking = false // the audio ended but onend never came
    await tick(1500)
    expect(await p).toBe('ended')
    expect(tts.getState().status).toBe('idle')
  })

  it('the watchdog does not cut off speech that is merely paused', async () => {
    const p = start({ key: 'wp', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    tts.pause()
    synth.speaking = false; synth.paused = true
    await tick(3000)
    expect(tts.getState().status).toBe('paused')
    tts.stop(); await p
  })
})

describe('slow (network) voices: the state is "loading", never "finished"', () => {
  it('between handing over the text and the engine\'s start event the status is loading, then speaking, then idle', async () => {
    synth.autoStart = false
    const p = tts.speak({ key: 'slow', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.utterances).toHaveLength(1)
    expect(tts.getState().status).toBe('loading') // audio has not begun, and it is NOT idle/finished
    tts.pause() // nothing to pause yet
    expect(synth.paused).toBe(false)
    synth.start()
    expect(tts.getState().status).toBe('speaking')
    synth.finish(); expect(await p).toBe('ended')
    expect(tts.getState().status).toBe('idle')
  })

  it('Stop works while the voice is still loading', async () => {
    synth.autoStart = false
    const p = tts.speak({ key: 'slow2', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    tts.stop()
    expect(await p).toBe('stopped')
    expect(tts.getState().status).toBe('idle')
  })

  it('an engine that takes the text and never starts is reported as failed instead of hanging', async () => {
    synth.autoStart = false
    const p = tts.speak({ key: 'never', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    synth.speaking = false // the engine silently dropped it
    await tick(5000)
    expect(await p).toBe('failed')
    expect(tts.getState()).toMatchObject({ status: 'idle', issue: 'failed' })
    expect(tts.getState().issueMessage).toMatch(/did not start/)
  })

  it('a voice that is merely slow is not declared failed while the engine is still working', async () => {
    synth.autoStart = false
    const p = tts.speak({ key: 'slowish', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(6000) // longer than the failure window, but synth.speaking stays true
    expect(tts.getState().status).toBe('loading')
    synth.start(); synth.finish()
    expect(await p).toBe('ended')
  })
})

describe('clean-up', () => {
  it('dispose stops speech, stops the watchdog and drops listeners', async () => {
    const p = start({ key: 'd', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    const fn = vi.fn()
    tts.subscribe(fn)
    tts.dispose()
    expect(synth.speaking).toBe(false)
    expect(await p).toBe('stopped')
    fn.mockClear()
    synth.fire('voiceschanged'); await tick(5000)
    expect(fn).not.toHaveBeenCalled()
  })

  it('reset forgets what was spoken so the same key can be spoken again (a new job)', async () => {
    const a = start({ key: 'job', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000); synth.finish(); await a
    expect(await tts.speak({ key: 'job', text: 'ठीक है।', lang: 'hi-IN' })).toBe('duplicate')
    tts.reset()
    const b = tts.speak({ key: 'job', text: 'ठीक है।', lang: 'hi-IN' })
    await tick(1000)
    expect(synth.utterances).toHaveLength(2)
    synth.finish(); expect(await b).toBe('ended')
  })
})
