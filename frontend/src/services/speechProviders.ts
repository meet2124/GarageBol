/**
 * Speech provider selection. Two real paths exist and they are NOT equivalent:
 *   browser - Web Speech API, live interim text, concrete language only, Chrome/Edge, needs internet in Chrome.
 *   server  - MediaRecorder upload to /api/speech/transcribe (Sarvam Saaras v4 by default), supports "auto" language, only if an engine is configured.
 */
import type { LanguageChoice, ProviderChoice, ProvidersResponse, RecordingInfo, SpeechProviderInfo } from '../types'
import { record } from './recorder'
import { recordingSupported } from './recorder'
import { listen, recognitionSupported, type ListenHandlers, type Listener } from './speech'

export type ActiveProvider = 'browser' | 'server' | 'none'

export interface Resolution {
  active: ActiveProvider
  /** Why this provider is active - shown in the UI so nobody is misled about where audio goes. */
  reason: string
  /** Language to actually pass to the engine; browser cannot auto-detect. */
  language: LanguageChoice
  languageNote?: string
  /** Server path only: which engine will transcribe and where the audio goes (shown to the mechanic). */
  engine?: string
  where?: string
}

/** The engine the server will use: its configured default if usable, else the first usable server engine. */
function serverEngine(server: ProvidersResponse | null): SpeechProviderInfo | undefined {
  const usable = server?.providers.filter((p) => p.server_side && p.available) ?? []
  return usable.find((p) => p.id === server?.default_provider) ?? usable[0]
}

export function resolveProvider(choice: ProviderChoice, language: LanguageChoice, server: ProvidersResponse | null): Resolution {
  const serverOk = !!server?.server_transcription_available && recordingSupported()
  const browserOk = recognitionSupported()
  // The server engine (Sarvam by default) is preferred whenever it is usable, for every language. Browser speech is used
  // only when the mechanic chose it, or when the server engine is unusable - and then the UI says so in plain words.
  const pickServer = choice === 'server' || (choice === 'auto' && serverOk)

  if (pickServer) {
    if (!serverOk) return { active: 'none', reason: 'Server transcription was chosen but no server engine is configured.', language }
    const engine = serverEngine(server)
    return {
      active: 'server', language, engine: engine?.label, where: engine?.runs_on,
      reason: `Recorded in the browser and transcribed by ${engine?.label ?? 'the server engine'} through this app's server.`,
    }
  }
  if (browserOk) {
    const notes: string[] = []
    if (choice === 'auto' && server && !server.server_transcription_available) {
      const def = server.providers.find((p) => p.id === server.default_provider)
      notes.push(`The server speech engine, ${def?.label ?? server.default_provider}, is not available${def ? `: ${def.reason}` : '.'} Browser speech is being used instead.`)
    }
    if (language === 'auto') {
      notes.push('Auto-detect needs a server speech engine; none is active, so Hindi was used.')
      return {
        active: 'browser', reason: 'Browser speech needs a language, so Hindi/Hinglish is used. Pick another language if you speak it.',
        language: 'hi-IN', languageNote: notes.join(' '),
      }
    }
    return { active: 'browser', reason: 'Browser speech recognition (Chrome/Edge).', language, languageNote: notes.join(' ') || undefined }
  }
  return { active: 'none', reason: 'This browser has no speech recognition and no server engine is configured. Type the job instead.', language }
}

export function startCapture(res: Resolution, h: ListenHandlers & { onAudio?: (b: Blob, durationMs?: number, rec?: RecordingInfo) => void }, utteranceId?: string): Listener {
  if (res.active === 'server') return record(res.language, h, utteranceId)
  return listen(res.language === 'auto' ? 'hi-IN' : res.language, h)
}
