import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../services/api'
import { transcribeBlob } from '../services/recorder'
import { cancelSpeech, errorFromRecognition, languageInfo, speak, type FinalMeta, type Listener } from '../services/speech'
import { resolveProvider, startCapture, type Resolution } from '../services/speechProviders'
import type {
  Correction, DraftJob, InterpretResponse, Issue, Job, Language, LanguageChoice, LocalizedText, ProviderChoice,
  ProvidersResponse, VoiceError, VoiceStage,
} from '../types'
import { newRequestId } from '../utils/format'

const STORAGE_KEY = 'garagebol.draft'

interface Stored { draft: DraftJob; issues: Issue[]; canConfirm: boolean; requestId: string; originalTranscript?: string }

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Stored) : null
  } catch {
    return null
  }
}
function writeStored(s: Stored | null) {
  try {
    if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* storage may be blocked; the draft then lives only in memory */ }
}

const NAME_TO_CODE: Record<string, Language> = {
  gujarati: 'gu-IN', hindi: 'hi-IN', english: 'en-IN', marathi: 'mr-IN', bengali: 'bn-IN', tamil: 'ta-IN',
  telugu: 'te-IN', kannada: 'kn-IN', malayalam: 'ml-IN', punjabi: 'pa-IN',
}
/** Engines report 'hi', 'hindi' or 'hi-IN'. Only map what we recognise; anything else stays unknown. */
export function languageFromDetected(d: string | null | undefined): Language | null {
  if (!d) return null
  const low = d.toLowerCase()
  if (NAME_TO_CODE[low]) return NAME_TO_CODE[low]
  const two = low.slice(0, 2)
  return (Object.values(NAME_TO_CODE) as Language[]).find((c) => c.startsWith(two + '-')) ?? null
}

export interface VoiceSettings {
  language: LanguageChoice
  provider?: ProviderChoice
  server?: ProvidersResponse | null
  speakReplies: boolean
  autoListen: boolean
}

export interface TranscriptInfo { provider: string; detectedLanguage: Language | null; durationMs: number | null; warnings: string[] }

/**
 * The voice journey: record -> transcribe -> extract -> read back -> explicit confirmation -> save.
 * Only `save()` talks to POST /api/jobs, and only after a confirmation (spoken "yes" or the Confirm button).
 */
export function useVoiceJob(settings: VoiceSettings) {
  const restored = useRef(readStored())
  const [stage, setStage] = useState<VoiceStage>(restored.current ? 'confirming' : 'idle')
  const [micActive, setMicActive] = useState(false) // true only once the browser confirms it is capturing audio
  const [draft, setDraft] = useState<DraftJob | null>(restored.current?.draft ?? null)
  const [issues, setIssues] = useState<Issue[]>(restored.current?.issues ?? [])
  const [canConfirm, setCanConfirm] = useState(restored.current?.canConfirm ?? false)
  const [transcript, setTranscript] = useState(restored.current?.originalTranscript ?? '') // exactly what the engine heard
  const [usedText, setUsedText] = useState<string | null>(null) // set only when the mechanic accepted vocabulary proposals
  const [info, setInfo] = useState<TranscriptInfo | null>(null)
  const [corrections, setCorrections] = useState<Correction[]>([])
  const [interim, setInterim] = useState('')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [level, setLevel] = useState(0)
  const [assistantSaid, setAssistantSaid] = useState<LocalizedText | null>(null)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const [error, setError] = useState<VoiceError | null>(null)
  const [saved, setSaved] = useState<Job | null>(null)
  const [hasAudio, setHasAudio] = useState(false)
  const [wasRestored] = useState(!!restored.current)
  const [resolution, setResolution] = useState<Resolution>(() => resolveProvider(settings.provider ?? 'auto', settings.language, settings.server ?? null))

  const requestId = useRef(restored.current?.requestId ?? newRequestId())
  const listener = useRef<Listener | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const draftRef = useRef(draft)
  draftRef.current = draft
  const lastTranscript = useRef('')
  const lastAudio = useRef<Blob | null>(null)
  const originalRef = useRef(restored.current?.originalTranscript ?? '')

  useEffect(() => () => { listener.current?.cancel(); cancelSpeech() }, [])
  useEffect(() => {
    setResolution(resolveProvider(settings.provider ?? 'auto', settings.language, settings.server ?? null))
  }, [settings.provider, settings.language, settings.server])

  const concrete = (): Language => {
    const l = settingsRef.current.language
    return l === 'auto' ? 'hi-IN' : l
  }

  const persist = useCallback((d: DraftJob | null, i: Issue[], ok: boolean) => {
    writeStored(d ? { draft: d, issues: i, canConfirm: ok, requestId: requestId.current, originalTranscript: originalRef.current } : null)
  }, [])

  const say = useCallback(async (text: LocalizedText, lang: Language) => {
    setAssistantSaid(text)
    if (!settingsRef.current.speakReplies) return
    const r = await speak(text, lang)
    setVoiceNote(r.fellBack ? 'No voice for this language is installed on this device, so the reply was read in English. The text is shown on screen.' : null)
  }, [])

  const apply = useCallback(async (res: InterpretResponse, lang: Language) => {
    if (res.draft) {
      setDraft(res.draft)
      setIssues(res.issues)
      setCanConfirm(res.can_confirm)
      if (res.intent === 'draft') requestId.current = newRequestId() // a brand-new draft gets a fresh idempotency key
      persist(res.draft, res.issues, res.can_confirm)
      setStage('confirming')
    } else {
      setStage(draftRef.current ? 'confirming' : 'idle')
    }
    await say(res.speak, lang)
    if (res.intent === 'confirm') { await save(); return }
    if (res.intent !== 'history' && settingsRef.current.autoListen && settingsRef.current.speakReplies) startListening()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleTranscript = useCallback(async (text: string, meta?: FinalMeta, forceNew = false, keepOriginal = false) => {
    const clean = text.trim()
    lastTranscript.current = clean
    const isNewDraft = forceNew || !draftRef.current
    if (isNewDraft && !keepOriginal) { originalRef.current = clean; setTranscript(clean); setUsedText(null) }
    if (keepOriginal) setUsedText(clean)
    setInterim('')
    setError(null)
    setStage('processing')
    const detected = languageFromDetected(meta?.detectedLanguage)
    if (meta) {
      setInfo({ provider: meta.provider, detectedLanguage: detected, durationMs: meta.durationMs ?? null, warnings: meta.warnings ?? [] })
      if (meta.audio) { lastAudio.current = meta.audio; setHasAudio(true) }
    }
    const lang: Language = detected ?? concrete()
    try {
      if (isNewDraft) {
        // Vocabulary proposals only - the original transcript is never edited without the mechanic's say-so.
        if (meta?.corrections) setCorrections(meta.corrections)
        else if (typeof api.corrections === 'function') api.corrections(clean).then(setCorrections).catch(() => setCorrections([]))
      }
      const res = await api.interpret({
        transcript: clean,
        language: lang,
        stage: isNewDraft ? 'idle' : 'confirming',
        draft: isNewDraft ? null : draftRef.current,
        vehicle_number: draftRef.current?.vehicle_number ?? undefined,
      })
      await apply(res, lang)
    } catch (e) {
      const offline = e instanceof ApiError && e.kind === 'network'
      setError({ kind: offline ? 'backend' : 'unknown', message: e instanceof Error ? e.message : 'Something went wrong.' })
      setStage(draftRef.current ? 'confirming' : 'idle')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startListening = useCallback((override?: LanguageChoice) => {
    setError(null)
    setInterim('')
    setElapsedMs(0)
    setLevel(0)
    const s = settingsRef.current
    const res = resolveProvider(s.provider ?? 'auto', override ?? s.language, s.server ?? null)
    setResolution(res)
    if (res.active === 'none') {
      setError({ kind: 'unsupported', message: `${res.reason} You can type the job below instead.` })
      return
    }
    cancelSpeech()
    listener.current?.cancel()
    setStage('listening')
    setMicActive(false)
    listener.current = startCapture(res, {
      onActive: () => setMicActive(true),
      onInterim: setInterim,
      onProgress: (ms, lv) => { setElapsedMs(ms); setLevel(lv) },
      onUploading: () => { setMicActive(false); setStage('transcribing') },
      onAudio: (b) => { lastAudio.current = b; setHasAudio(true) },
      onFinal: (text, meta) => { setMicActive(false); void handleTranscript(text, meta ?? { provider: res.active }) },
      onError: (kind, message) => {
        setMicActive(false)
        setInterim('')
        setError({ kind, message })
        setStage(draftRef.current ? 'confirming' : 'idle') // the draft (and any recording) survives any recognition failure
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Re-send the kept recording (optionally in another language) without asking the mechanic to speak again. */
  const retryTranscription = useCallback((language?: LanguageChoice) => {
    const blob = lastAudio.current
    if (!blob) { startListening(language); return }
    setError(null)
    setStage('transcribing')
    void transcribeBlob(blob, language ?? settingsRef.current.language, {
      onUploading: () => undefined,
      onFinal: (t, meta) => void handleTranscript(t, meta, true),
      onError: (kind, message) => { setError({ kind, message }); setStage(draftRef.current ? 'confirming' : 'idle') },
    })
  }, [handleTranscript, startListening])

  const acceptCorrections = useCallback((chosen: Correction[]) => {
    if (!chosen.length) return
    let text = originalRef.current
    for (const c of [...chosen].sort((a, b) => b.start - a.start)) text = text.slice(0, c.start) + c.suggestion + text.slice(c.end)
    setCorrections((cur) => cur.filter((c) => !chosen.includes(c)))
    void handleTranscript(text, undefined, true, true) // the original transcript stays exactly as heard
  }, [handleTranscript])

  const save = useCallback(async () => {
    const d = draftRef.current
    if (!d) return
    if (!navigator.onLine) {
      setError({ kind: 'offline', message: 'You are offline. The draft is kept on this device; confirm again when the connection is back.' })
      return
    }
    setStage('saving')
    setError(null)
    try {
      const job = await api.createJob(requestId.current, { ...d, confirmed: true })
      setSaved(job)
      setStage('saved')
      persist(null, [], false)
      setDraft(null)
      lastAudio.current = null
      setHasAudio(false)
      if (job.spoken_confirmation) await say(job.spoken_confirmation, concrete())
    } catch (e) {
      setStage('confirming')
      setError({
        kind: e instanceof ApiError && e.kind === 'network' ? 'backend' : 'unknown',
        message: e instanceof Error ? e.message : 'Could not save the job.',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Explicit tap on the Confirm button - equivalent to a spoken "yes". */
  const confirmByTap = useCallback(() => { if (canConfirm) void save() }, [canConfirm, save])

  const stopListening = useCallback(() => listener.current?.stop(), [])
  const cancelListening = useCallback(() => {
    listener.current?.cancel()
    setMicActive(false)
    setInterim('')
    setStage(draftRef.current ? 'confirming' : 'idle')
  }, [])

  const retryLast = useCallback(() => { if (lastTranscript.current) void handleTranscript(lastTranscript.current) }, [handleTranscript])
  const submitText = useCallback((text: string) => { if (text.trim()) void handleTranscript(text) }, [handleTranscript])

  /** Hand-edit the plate / model / items, then let the server re-validate (no silent corrections). */
  const editDraft = useCallback(async (patch: Partial<DraftJob>) => {
    const d = draftRef.current
    if (!d) return
    const next = { ...d, ...patch }
    try {
      const res = await api.preview({ draft: next, language: concrete() })
      setDraft(res.draft)
      setIssues(res.issues)
      setCanConfirm(res.can_confirm)
      persist(res.draft, res.issues, res.can_confirm)
      setError(null)
    } catch (e) {
      setError({ kind: 'backend', message: e instanceof Error ? e.message : 'Could not validate the change.' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist])

  const discard = useCallback(() => {
    listener.current?.cancel()
    cancelSpeech()
    persist(null, [], false)
    setDraft(null)
    setIssues([])
    setCanConfirm(false)
    setTranscript('')
    setUsedText(null)
    originalRef.current = ''
    setInfo(null)
    setCorrections([])
    setInterim('')
    setAssistantSaid(null)
    setError(null)
    setSaved(null)
    setMicActive(false)
    lastAudio.current = null
    setHasAudio(false)
    requestId.current = newRequestId()
    setStage('idle')
  }, [persist])

  return {
    stage, micActive, draft, issues, canConfirm, transcript, usedText, info, corrections, interim, elapsedMs, level, assistantSaid, voiceNote,
    error, saved, wasRestored, hasAudio, resolution,
    startListening: () => startListening(), stopListening, cancelListening, submitText, confirmByTap, editDraft, discard, retryLast,
    retryTranscription, retryInLanguage: (l: LanguageChoice) => (hasAudio ? retryTranscription(l) : startListening(l)),
    acceptCorrections,
    dismissError: () => setError(null),
    errorFromRecognition,
    languageInfo,
  }
}
