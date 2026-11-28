import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../services/api'
import { cancelSpeech, errorFromRecognition, listen, recognitionSupported, speak, type Listener } from '../services/speech'
import type { DraftJob, InterpretResponse, Issue, Job, Language, LocalizedText, VoiceError, VoiceStage } from '../types'
import { newRequestId } from '../utils/format'

const STORAGE_KEY = 'garagebol.draft'

interface Stored { draft: DraftJob; issues: Issue[]; canConfirm: boolean; requestId: string }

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

export interface VoiceSettings { language: Language; speakReplies: boolean; autoListen: boolean }

/**
 * The voice journey: listen -> transcribe -> extract -> read back -> explicit confirmation -> save.
 * Only `save()` talks to POST /api/jobs, and only after a confirmation (spoken "yes" or the Confirm button).
 */
export function useVoiceJob(settings: VoiceSettings) {
  const restored = useRef(readStored())
  const [stage, setStage] = useState<VoiceStage>(restored.current ? 'confirming' : 'idle')
  const [micActive, setMicActive] = useState(false) // true only once the browser confirms it is capturing audio
  const [draft, setDraft] = useState<DraftJob | null>(restored.current?.draft ?? null)
  const [issues, setIssues] = useState<Issue[]>(restored.current?.issues ?? [])
  const [canConfirm, setCanConfirm] = useState(restored.current?.canConfirm ?? false)
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const [assistantSaid, setAssistantSaid] = useState<LocalizedText | null>(null)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const [error, setError] = useState<VoiceError | null>(null)
  const [saved, setSaved] = useState<Job | null>(null)
  const [wasRestored] = useState(!!restored.current)

  const requestId = useRef(restored.current?.requestId ?? newRequestId())
  const listener = useRef<Listener | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const draftRef = useRef(draft)
  draftRef.current = draft
  const lastTranscript = useRef('')

  useEffect(() => () => { listener.current?.cancel(); cancelSpeech() }, [])

  const persist = useCallback((d: DraftJob | null, i: Issue[], ok: boolean) => {
    writeStored(d ? { draft: d, issues: i, canConfirm: ok, requestId: requestId.current } : null)
  }, [])

  const say = useCallback(async (text: LocalizedText) => {
    setAssistantSaid(text)
    const s = settingsRef.current
    if (!s.speakReplies) return
    const r = await speak(text, s.language)
    setVoiceNote(r.fellBack ? 'No voice for this language is installed on this device, so the reply was read in English. The text is shown on screen.' : null)
  }, [])

  const startListening = useCallback(() => {
    setError(null)
    setInterim('')
    if (!recognitionSupported()) {
      setError({ kind: 'unsupported', message: 'This browser has no speech recognition (use Chrome or Edge). You can type the job below instead.' })
      return
    }
    cancelSpeech()
    listener.current?.cancel()
    setStage('listening')
    setMicActive(false)
    listener.current = listen(settingsRef.current.language, {
      onActive: () => setMicActive(true),
      onInterim: setInterim,
      onFinal: (text) => { setMicActive(false); void handleTranscript(text) },
      onError: (kind, message) => {
        setMicActive(false)
        setInterim('')
        setError({ kind, message })
        setStage(draftRef.current ? 'confirming' : 'idle') // the draft survives any recognition failure
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const apply = useCallback(async (res: InterpretResponse) => {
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
    if (res.intent === 'confirm') {
      await say(res.speak)
      await save()
      return
    }
    await say(res.speak)
    if (res.intent !== 'history' && settingsRef.current.autoListen && settingsRef.current.speakReplies) startListening()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleTranscript = useCallback(async (text: string) => {
    const clean = text.trim()
    lastTranscript.current = clean
    setTranscript(clean)
    setInterim('')
    setError(null)
    setStage('processing')
    try {
      const res = await api.interpret({
        transcript: clean,
        language: settingsRef.current.language,
        stage: draftRef.current ? 'confirming' : 'idle',
        draft: draftRef.current,
        vehicle_number: draftRef.current?.vehicle_number ?? undefined,
      })
      await apply(res)
    } catch (e) {
      const offline = e instanceof ApiError && e.kind === 'network'
      setError({ kind: offline ? 'backend' : 'unknown', message: e instanceof Error ? e.message : 'Something went wrong.' })
      setStage(draftRef.current ? 'confirming' : 'idle')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      if (job.spoken_confirmation) await say(job.spoken_confirmation)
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
      const res = await api.preview({ draft: next, language: settingsRef.current.language })
      setDraft(res.draft)
      setIssues(res.issues)
      setCanConfirm(res.can_confirm)
      persist(res.draft, res.issues, res.can_confirm)
      setError(null)
    } catch (e) {
      setError({ kind: 'backend', message: e instanceof Error ? e.message : 'Could not validate the change.' })
    }
  }, [persist])

  const discard = useCallback(() => {
    listener.current?.cancel()
    cancelSpeech()
    persist(null, [], false)
    setDraft(null)
    setIssues([])
    setCanConfirm(false)
    setTranscript('')
    setInterim('')
    setAssistantSaid(null)
    setError(null)
    setSaved(null)
    setMicActive(false)
    requestId.current = newRequestId()
    setStage('idle')
  }, [persist])

  return {
    stage, micActive, draft, issues, canConfirm, transcript, interim, assistantSaid, voiceNote, error, saved, wasRestored,
    startListening, stopListening, cancelListening, submitText, confirmByTap, editDraft, discard, retryLast,
    dismissError: () => setError(null),
    errorFromRecognition,
  }
}
