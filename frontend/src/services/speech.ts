/**
 * Browser speech layer. Everything here runs on the device (Web Speech API); nothing is simulated.
 * The `SpeechInput`/`SpeechOutput` shapes are the seam where a server-side provider could be added later.
 */
import type { Language, LocalizedText, VoiceErrorKind } from '../types'

// Minimal typings for the (still vendor-prefixed) Web Speech recognition API.
interface RecognitionResult { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEvent { resultIndex: number; results: ArrayLike<RecognitionResult> }
interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onaudiostart: (() => void) | null
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => RecognitionLike

function ctor(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const recognitionSupported = () => typeof window !== 'undefined' && !!ctor()
export const synthesisSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

export interface LanguageInfo {
  code: Language
  label: string
  native: string
  /** Which of GarageBol's built-in read-back translations to show/speak. Other languages read back in English. */
  short: 'en' | 'hi' | 'gu'
  /** Honest status shown in the UI. Nothing here is "tested" until real-microphone results exist in docs/SPEECH_EVAL.md. */
  note: string
}
export const LANGUAGES: LanguageInfo[] = [
  { code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી', short: 'gu', note: 'Read-back in Gujarati' },
  { code: 'hi-IN', label: 'Hindi / Hinglish', native: 'हिन्दी', short: 'hi', note: 'Read-back in Hindi' },
  { code: 'en-IN', label: 'English (India)', native: 'English', short: 'en', note: 'Read-back in English' },
  { code: 'mr-IN', label: 'Marathi', native: 'मराठी', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'bn-IN', label: 'Bengali', native: 'বাংলা', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'ta-IN', label: 'Tamil', native: 'தமிழ்', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'te-IN', label: 'Telugu', native: 'తెలుగు', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'ml-IN', label: 'Malayalam', native: 'മലയാളം', short: 'en', note: 'Recognition only; read-back in English' },
  { code: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ', short: 'en', note: 'Recognition only; read-back in English' },
]
export const languageInfo = (code: Language): LanguageInfo => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[2]

/** Extra details a recognition provider can attach to the final transcript. */
export interface FinalMeta {
  provider: 'browser' | string
  detectedLanguage?: string | null
  durationMs?: number
  warnings?: string[]
  corrections?: import('../types').Correction[]
  audio?: Blob
}

export const errorFromRecognition = (code: string): { kind: VoiceErrorKind; message: string } => {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return { kind: 'permission', message: 'Microphone permission was denied. Allow the microphone in the browser address bar, then try again - or type the job below.' }
    case 'no-speech':
      return { kind: 'no-speech', message: 'I did not hear anything. Your draft is unchanged. Tap the microphone and try again.' }
    case 'audio-capture':
      return { kind: 'no-microphone', message: 'No microphone was found on this device. Connect one, or type the job below.' }
    case 'network':
      return { kind: 'speech-network', message: 'The browser speech service could not be reached (it needs internet in Chrome). Type the job below instead.' }
    case 'language-not-supported':
      return { kind: 'speech-language', message: 'This browser cannot recognise that language. Pick another language or type the job.' }
    default:
      return { kind: 'unknown', message: `Speech recognition stopped (${code}). Please try again or type the job.` }
  }
}

export interface Listener {
  stop(): void // finish and deliver what was heard
  cancel(): void // discard everything
}

export interface ListenHandlers {
  onActive: () => void // fires only when the browser confirms audio capture started
  onInterim: (text: string) => void
  onFinal: (text: string, meta?: FinalMeta) => void
  onProgress?: (elapsedMs: number, level: number) => void // server recording only
  onUploading?: () => void // server recording only: audio captured, upload/transcription started
  onError: (kind: VoiceErrorKind, message: string) => void
}

export function listen(lang: Language, h: ListenHandlers): Listener {
  const C = ctor()
  if (!C) {
    h.onError('unsupported', 'This browser has no speech recognition. Use Chrome or Edge, or type the job below.')
    return { stop() {}, cancel() {} }
  }
  const rec = new C()
  rec.lang = lang
  rec.continuous = false
  rec.interimResults = true
  rec.maxAlternatives = 1
  let finalText = ''
  let cancelled = false
  let errored = false
  let done = false

  rec.onaudiostart = rec.onstart = () => { if (!cancelled) h.onActive() }
  rec.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finalText += r[0].transcript + ' '
      else interim += r[0].transcript
    }
    if (!cancelled) h.onInterim((finalText + interim).trim())
  }
  rec.onerror = (e) => {
    if (cancelled || e.error === 'aborted') return
    errored = true
    const { kind, message } = errorFromRecognition(e.error)
    h.onError(kind, message)
  }
  rec.onend = () => {
    if (cancelled || errored || done) return
    done = true
    const text = finalText.trim()
    if (text) h.onFinal(text, { provider: 'browser' })
    else h.onError('no-speech', errorFromRecognition('no-speech').message)
  }
  try {
    rec.start()
  } catch {
    errored = true
    h.onError('unknown', 'Could not start the microphone. Please try again.')
  }
  return {
    stop: () => { try { rec.stop() } catch { /* already stopped */ } },
    cancel: () => { cancelled = true; try { rec.abort() } catch { /* already stopped */ } },
  }
}

// ----------------------------------------------------------------------------- speaking

const voiceCache: { list: SpeechSynthesisVoice[] } = { list: [] }
function voices(): SpeechSynthesisVoice[] {
  if (!synthesisSupported()) return []
  const v = window.speechSynthesis.getVoices()
  if (v.length) voiceCache.list = v
  return voiceCache.list
}

export const voiceFor = (lang: Language) =>
  voices().find((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase()) ??
  voices().find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()))

export function cancelSpeech() {
  if (synthesisSupported()) window.speechSynthesis.cancel()
}

export interface SpeakResult { spoken: boolean; usedLang: Language; fellBack: boolean }

/** Speak in the chosen language; if the device has no voice for it, read the English text instead (and say so). */
export function speak(text: LocalizedText, lang: Language): Promise<SpeakResult> {
  if (!synthesisSupported()) return Promise.resolve({ spoken: false, usedLang: lang, fellBack: false })
  const short = languageInfo(lang).short
  let useLang: Language = short === 'en' ? 'en-IN' : lang // languages without translations are read in English
  let voice = voiceFor(useLang)
  if (!voice && useLang !== 'en-IN') {
    useLang = 'en-IN'
    voice = voiceFor('en-IN')
  }
  const body = useLang === lang && short !== 'en' ? text[short] : text.en
  return new Promise((resolve) => {
    const synth = window.speechSynthesis
    synth.cancel()
    const u = new SpeechSynthesisUtterance(body)
    u.lang = useLang
    if (voice) u.voice = voice
    u.rate = 0.95
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve({ spoken: true, usedLang: useLang, fellBack: short !== 'en' && useLang !== lang })
    }
    u.onend = finish
    u.onerror = finish
    window.setTimeout(finish, 1500 + body.length * 90) // some browsers never fire onend
    synth.speak(u)
  })
}
