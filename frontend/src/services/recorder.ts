/**
 * Server-side recognition path: capture audio with MediaRecorder, upload it to POST /api/speech/transcribe.
 * Nothing here is simulated: if the browser cannot record or the server has no engine, the caller gets a real error.
 */
import type { Language, LanguageChoice, VoiceErrorKind } from '../types'
import { api, ApiError } from './api'
import type { ListenHandlers, Listener } from './speech'

export const MAX_RECORDING_MS = 30_000
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

export const recordingSupported = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

export function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t))
}

export function mediaErrorKind(e: unknown): { kind: VoiceErrorKind; message: string } {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return { kind: 'permission', message: 'Microphone permission was denied. Allow the microphone in the browser address bar (it needs HTTPS or localhost), then try again - or type the job.' }
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return { kind: 'no-microphone', message: 'No microphone was found on this device. Connect one, or type the job.' }
  return { kind: 'unknown', message: 'Could not start recording. Close other apps using the microphone and try again.' }
}

/** Upload (or re-upload) an existing recording - used for "retry" and "retry in another language". */
export async function transcribeBlob(audio: Blob, language: LanguageChoice, h: Pick<ListenHandlers, 'onFinal' | 'onError' | 'onUploading'>, cancelled: () => boolean = () => false) {
  h.onUploading?.()
  try {
    const r = await api.transcribe(audio, language, 'auto')
    if (cancelled()) return
    if (!r.transcript.trim()) {
      h.onError('no-speech', 'No speech was detected in the recording. Try again closer to the microphone.')
      return
    }
    h.onFinal(r.transcript, {
      provider: r.provider, detectedLanguage: r.detected_language, durationMs: r.duration_ms,
      warnings: r.warnings, corrections: r.proposed_corrections, audio,
    })
  } catch (e) {
    if (cancelled()) return
    const err = e as ApiError
    const kind: VoiceErrorKind = err.kind === 'network' ? 'backend' : 'server-speech'
    // The recording is NOT discarded: the caller still holds the blob and can retry.
    h.onError(kind, err.message)
  }
}

export function record(language: LanguageChoice, h: ListenHandlers & { onAudio?: (b: Blob) => void }): Listener {
  let cancelled = false
  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let timer = 0
  let limit = 0
  let audioCtx: AudioContext | null = null
  const chunks: BlobPart[] = []
  const started = { at: 0 }

  const cleanup = () => {
    window.clearInterval(timer)
    window.clearTimeout(limit)
    stream?.getTracks().forEach((t) => t.stop())
    void audioCtx?.close().catch(() => undefined)
    audioCtx = null
  }

  void (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (e) {
      const { kind, message } = mediaErrorKind(e)
      if (!cancelled) h.onError(kind, message)
      return
    }
    if (cancelled) { cleanup(); return }

    let analyser: AnalyserNode | null = null
    try { // level meter is a nicety; recording must work without it
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (Ctx) {
        audioCtx = new Ctx()
        analyser = audioCtx.createAnalyser()
        analyser.fftSize = 256
        audioCtx.createMediaStreamSource(stream).connect(analyser)
      }
    } catch { analyser = null }

    const mime = pickMimeType()
    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    } catch {
      cleanup()
      h.onError('unsupported', 'This browser cannot record audio in a supported format. Use browser speech or type the job.')
      return
    }
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    recorder.onerror = () => { if (!cancelled) { cleanup(); h.onError('unknown', 'Recording was interrupted. Please try again.') } }
    recorder.onstart = () => {
      started.at = Date.now()
      if (!cancelled) h.onActive()
      timer = window.setInterval(() => {
        let level = 0
        if (analyser) {
          const buf = new Uint8Array(analyser.frequencyBinCount)
          analyser.getByteTimeDomainData(buf)
          level = Math.min(1, Math.max(...buf.map((v) => Math.abs(v - 128))) / 64)
        }
        h.onProgress?.(Date.now() - started.at, level)
      }, 100)
      limit = window.setTimeout(() => recorder?.state === 'recording' && recorder.stop(), MAX_RECORDING_MS)
    }
    recorder.onstop = () => {
      const elapsed = Date.now() - started.at
      cleanup()
      if (cancelled) return
      const blob = new Blob(chunks, { type: recorder?.mimeType || mime || 'audio/webm' })
      if (!blob.size || elapsed < 300) {
        h.onError('no-speech', 'The recording was empty. Hold the microphone a little longer and speak clearly.')
        return
      }
      h.onAudio?.(blob)
      void transcribeBlob(blob, language, h, () => cancelled)
    }
    recorder.start()
  })()

  return {
    stop: () => { if (recorder?.state === 'recording') recorder.stop() },
    cancel: () => { cancelled = true; try { if (recorder?.state === 'recording') recorder.stop() } catch { /* already stopped */ } cleanup() },
  }
}

export type { Language }
