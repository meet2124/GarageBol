/**
 * Speech provider selection. Two real paths exist and they are NOT equivalent:
 *   browser - Web Speech API, live interim text, concrete language only, Chrome/Edge, needs internet in Chrome.
 *   server  - MediaRecorder upload to /api/speech/transcribe, supports "auto" language, only if an engine is configured.
 */
import type { LanguageChoice, ProviderChoice, ProvidersResponse } from '../types'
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
}

export function resolveProvider(choice: ProviderChoice, language: LanguageChoice, server: ProvidersResponse | null): Resolution {
  const serverOk = !!server?.server_transcription_available && recordingSupported()
  const browserOk = recognitionSupported()
  const pickServer = choice === 'server' || (choice === 'auto' && language === 'auto' && serverOk) || (choice === 'auto' && !browserOk && serverOk)

  if (pickServer) {
    if (!serverOk) return { active: 'none', reason: 'Server transcription was chosen but no server engine is configured.', language }
    return { active: 'server', reason: 'Recorded in the browser and transcribed on the server.', language }
  }
  if (browserOk) {
    if (language === 'auto') {
      return {
        active: 'browser', reason: 'Browser speech needs a language, so Hindi/Hinglish is used. Pick another language if you speak it.',
        language: 'hi-IN', languageNote: 'Auto-detect needs a server speech engine; none is active, so Hindi was used.',
      }
    }
    return { active: 'browser', reason: 'Browser speech recognition (Chrome/Edge).', language }
  }
  return { active: 'none', reason: 'This browser has no speech recognition and no server engine is configured. Type the job instead.', language }
}

export function startCapture(res: Resolution, h: ListenHandlers & { onAudio?: (b: Blob) => void }): Listener {
  if (res.active === 'server') return record(res.language, h)
  return listen(res.language === 'auto' ? 'hi-IN' : res.language, h)
}
