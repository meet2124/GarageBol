/**
 * Server-side recognition path: capture audio with MediaRecorder, upload it to POST /api/speech/transcribe.
 * Nothing here is simulated: if the browser cannot record or the server has no engine, the caller gets a real error.
 */
import type { Language, LanguageChoice, RecordingInfo, VoiceErrorKind } from '../types'
import { api, ApiError } from './api'
import type { ListenHandlers, Listener } from './speech'

// Sarvam's synchronous API accepts at most 30 s of audio. Stop a little early so container overhead can never push a clip over.
export const MAX_RECORDING_MS = 28_000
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

/** Which kind of failure was it? The UI offers different recoveries (retry the upload vs. record again vs. type). */
function kindForError(err: ApiError): VoiceErrorKind {
  if (err.kind === 'network') return 'backend'
  if (err.code === 'no_speech_detected') return 'no-speech'
  if (err.code === 'audio_too_long') return 'too-long'
  return 'server-speech'
}

/** SHA-256 of the recording, computed in the browser before upload. null when the browser cannot (then integrity is "unchecked"). */
export async function sha256Hex(blob: Blob): Promise<string | null> {
  try {
    const buf = typeof blob.arrayBuffer === 'function' ? await blob.arrayBuffer() : await new Response(blob).arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

/** Upload (or re-upload) an existing recording - used for "retry" and "retry in another language". */
export async function transcribeBlob(
  audio: Blob, language: LanguageChoice, h: Pick<ListenHandlers, 'onFinal' | 'onError' | 'onUploading'>,
  cancelled: () => boolean = () => false,
  opts: { durationMs?: number; notes?: string[]; utteranceId?: string; recording?: RecordingInfo } = {},
) {
  h.onUploading?.()
  try {
    const sha = await sha256Hex(audio)
    if (cancelled()) return
    const r = await api.transcribe(audio, language, 'auto', { durationMs: opts.durationMs, utteranceId: opts.utteranceId, clientSha256: sha ?? undefined })
    if (cancelled()) return
    if (opts.utteranceId && r.utterance_id && r.utterance_id !== opts.utteranceId) {
      h.onError('server-speech', 'The server answered a different recording, so that reply was discarded. Please try again.')
      return
    }
    // The server hashes the bytes it received AND the bytes it forwarded to the engine; both must equal what we recorded.
    const verified = !!sha && r.audio?.received_sha256 === sha && r.audio?.sent_matches_received !== false && (!r.audio?.sent_sha256 || r.audio.sent_sha256 === sha)
    if (sha && r.audio?.received_sha256 && !verified) {
      h.onError('server-speech', 'The audio the speech engine received is not identical to your recording, so the transcript was not used. Please try again.')
      return
    }
    if (!r.transcript.trim()) {
      h.onError('no-speech', 'No speech was detected in the recording. Try again closer to the microphone.')
      return
    }
    h.onFinal(r.transcript, {
      provider: r.provider, model: r.model, mode: r.mode, languageSent: r.language_sent, engineRequestId: r.request_id,
      languageProbability: r.language_probability, detectedLanguage: r.detected_language,
      durationMs: r.duration_ms, warnings: [...(opts.notes ?? []), ...r.warnings], corrections: r.proposed_corrections, audio,
      recording: { ...opts.recording, mimeType: audio.type || 'unknown', bytes: audio.size, durationMs: opts.durationMs ?? opts.recording?.durationMs, sha256: sha ?? undefined },
      integrity: verified ? 'verified' : 'unchecked',
    })
  } catch (e) {
    if (cancelled()) return
    const err = e as ApiError
    // The recording is NOT discarded: the caller still holds the blob and can retry.
    h.onError(kindForError(err), err.message)
  }
}

export function record(language: LanguageChoice, h: ListenHandlers & { onAudio?: (b: Blob, durationMs?: number, rec?: RecordingInfo) => void }, utteranceId?: string): Listener {
  let cancelled = false
  let autoStopped = false
  let capture: { sampleRate?: number; channels?: number } = {}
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
    const trackSettings = stream.getAudioTracks()[0]?.getSettings?.() // capture settings as the browser reports them; the encoded file's rate is NOT verified
    capture = { sampleRate: trackSettings?.sampleRate, channels: trackSettings?.channelCount }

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
      limit = window.setTimeout(() => { if (recorder?.state === 'recording') { autoStopped = true; recorder.stop() } }, MAX_RECORDING_MS)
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
      const recording: RecordingInfo = { mimeType: blob.type, bytes: blob.size, durationMs: elapsed, ...capture }
      h.onAudio?.(blob, elapsed, recording)
      const notes = autoStopped ? [`Recording stopped automatically at the ${MAX_RECORDING_MS / 1000}-second limit. Anything said after that was not captured.`] : []
      void transcribeBlob(blob, language, h, () => cancelled, { durationMs: elapsed, notes, utteranceId, recording })
    }
    recorder.start()
  })()

  return {
    stop: () => { if (recorder?.state === 'recording') recorder.stop() },
    cancel: () => { cancelled = true; try { if (recorder?.state === 'recording') recorder.stop() } catch { /* already stopped */ } cleanup() },
  }
}

export type { Language }
