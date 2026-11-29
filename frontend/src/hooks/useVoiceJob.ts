import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../services/api'
import { transcribeBlob } from '../services/recorder'
import { errorFromRecognition, languageInfo, type FinalMeta, type Listener } from '../services/speech'
import { resolveProvider, startCapture, type Resolution } from '../services/speechProviders'
import { readbackPlan, tts, type TtsOutcome } from '../services/tts'
import type {
  Correction, DraftJob, InterpretResponse, Issue, Job, Language, LanguageChoice, LocalizedText, ProviderChoice,
  ProvidersResponse, RecordingInfo, RememberResult, VoiceError, VoiceStage,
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
  voiceRate?: number
  voiceUris?: Record<string, string>
}

/** Metadata of ONE engine response. It always travels together with the text it describes (see `Heard`). */
export interface TranscriptInfo {
  provider: string
  model: string | null
  mode: string | null
  /** Language-ID probability from the engine; NOT transcription accuracy. */
  languageProbability: number | null
  /** The engine's language mapped to one GarageBol offers, or null (unknown to us). */
  detectedLanguage: Language | null
  /** Exactly what the engine returned (e.g. 'gu-IN', or a code we do not offer). null = the engine did not report one. */
  returnedLanguage: string | null
  /** What the mechanic selected. */
  requestedLanguage: LanguageChoice
  /** What the server really sent to the engine ('unknown' = auto-detect). */
  languageSent: string | null
  durationMs: number | null
  warnings: string[]
  recording: RecordingInfo | null
  integrity: 'verified' | 'unchecked'
  engineRequestId: string | null
}

/**
 * "What I heard": the latest utterance, its engine metadata and its proposals, as ONE value. It is replaced in a single
 * state update from a single response, so text and language can never come from different recordings.
 */
export interface Heard {
  /** The utterance id: sent to the server with the audio, echoed back, and checked before anything is applied. */
  id: string
  text: string
  source: 'voice' | 'typed'
  /** job = starts (or rebuilds) the draft. reply = said while a job was open, so treated as an answer to the read-back. */
  role: 'job' | 'reply'
  info: TranscriptInfo | null
  corrections: Correction[]
  /** A newer recording has started (or failed) and this text is from the PREVIOUS one - shown as such, never as current. */
  stale: boolean
}

/** A vehicle number that was rebuilt from spoken words must be acknowledged by the mechanic before the job can be confirmed. */
export interface PlateCheck { plate: string; acknowledged: boolean }

/** A correction that was just remembered - shown with an Undo so memory is never silent. */
export interface MemoryNote { id: number; original: string; corrected: string }

/** A different vehicle number plus new work was heard while a job was open. Nothing was changed; the mechanic chooses. */
export interface PlateConflict { id: string; text: string; heardNumber: string; meta?: FinalMeta; requested: LanguageChoice; source: Heard['source'] }

interface TranscriptOpts {
  id: string
  meta?: FinalMeta
  forceNew?: boolean
  keepOriginal?: boolean // the engine's text stays as heard; this text is only what extraction used
  keepInfo?: boolean // re-reading the SAME utterance: keep its engine metadata
  source?: Heard['source']
  requested?: LanguageChoice
}

const infoFromMeta = (meta: FinalMeta, requested: LanguageChoice): TranscriptInfo => ({
  provider: meta.provider, model: meta.model ?? null, mode: meta.mode ?? null, languageProbability: meta.languageProbability ?? null,
  detectedLanguage: languageFromDetected(meta.detectedLanguage), returnedLanguage: meta.detectedLanguage ?? null,
  requestedLanguage: requested, languageSent: meta.languageSent ?? null, durationMs: meta.durationMs ?? null,
  warnings: meta.warnings ?? [], recording: meta.recording ?? null, integrity: meta.integrity ?? 'unchecked', engineRequestId: meta.engineRequestId ?? null,
})

/**
 * The voice journey: record -> transcribe -> extract -> read back -> explicit confirmation -> save.
 * Only `save()` talks to POST /api/jobs, and only after a confirmation (spoken "yes" or the Confirm button).
 *
 * Concurrency rule: every recording / typed message / retry gets a new utterance id and becomes the ONLY active one.
 * Every async step (upload, transcription, interpretation, read-back) re-checks that its id is still active before it
 * touches state, so a slow older response can never overwrite a newer result, trigger a save, or restart the mic.
 */
export function useVoiceJob(settings: VoiceSettings) {
  const restored = useRef(readStored())
  const [stage, setStage] = useState<VoiceStage>(restored.current ? 'confirming' : 'idle')
  const [micActive, setMicActive] = useState(false) // true only once the browser confirms it is capturing audio
  const [draft, setDraft] = useState<DraftJob | null>(restored.current?.draft ?? null)
  const [issues, setIssues] = useState<Issue[]>(restored.current?.issues ?? [])
  const [canConfirm, setCanConfirm] = useState(restored.current?.canConfirm ?? false)
  const [transcript, setTranscript] = useState(restored.current?.originalTranscript ?? '') // the text the OPEN JOB was started from
  const [usedText, setUsedText] = useState<string | null>(null) // set only when the mechanic accepted proposals / edited the text
  const [heard, setHeard] = useState<Heard | null>(() => restored.current?.originalTranscript
    ? { id: 'restored', text: restored.current.originalTranscript, source: 'voice', role: 'job', info: null, corrections: [], stale: false }
    : null)
  const [conflict, setConflict] = useState<PlateConflict | null>(null)
  // The number was rebuilt from spoken words: the mechanic must tick "correct" (tied to THIS plate) before confirming.
  const [plateCheck, setPlateCheck] = useState<PlateCheck | null>(() => {
    const r = restored.current
    return r && r.draft.vehicle_number && r.issues?.some((i) => i.code === 'check_registration') ? { plate: r.draft.vehicle_number, acknowledged: false } : null
  })
  const [remembered, setRemembered] = useState<MemoryNote[]>([])
  const [interim, setInterim] = useState('')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [level, setLevel] = useState(0)
  const [assistantSaid, setAssistantSaid] = useState<LocalizedText | null>(null)
  const [assistantLang, setAssistantLang] = useState<Language>('en-IN') // the language GarageBol is answering in (what the voice must speak)
  const readbackAudible = useRef(false) // the last READ-BACK was actually heard in full (a spoken "yes" only counts then)
  const [error, setError] = useState<VoiceError | null>(null)
  const [saved, setSaved] = useState<Job | null>(null)
  const [hasAudio, setHasAudio] = useState(false)
  const [wasRestored] = useState(!!restored.current)
  const [resolution, setResolution] = useState<Resolution>(() => resolveProvider(settings.provider ?? 'auto', settings.language, settings.server ?? null))

  const requestId = useRef(restored.current?.requestId ?? newRequestId()) // idempotency key of the JOB (not of an utterance)
  const listener = useRef<Listener | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const draftRef = useRef(draft)
  draftRef.current = draft
  const heardRef = useRef(heard)
  heardRef.current = heard
  const usedTextRef = useRef(usedText)
  usedTextRef.current = usedText
  const conflictRef = useRef(conflict)
  conflictRef.current = conflict
  const plateCheckRef = useRef(plateCheck)
  plateCheckRef.current = plateCheck
  const lastTranscript = useRef('')
  const lastAudio = useRef<Blob | null>(null)
  const lastAudioMs = useRef<number | undefined>(undefined)
  const lastRecording = useRef<RecordingInfo | undefined>(undefined)
  const originalRef = useRef(restored.current?.originalTranscript ?? '')

  // ---- utterance identity ----
  const seq = useRef(0)
  const activeId = useRef('')
  const beginUtterance = () => {
    activeId.current = `u${++seq.current}-${Math.random().toString(36).slice(2, 8)}`
    return activeId.current
  }
  const isCurrent = (id: string) => id === activeId.current

  useEffect(() => () => { activeId.current = ''; listener.current?.cancel(); tts.stop() }, [])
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

  /** Show GarageBol's reply and (if automatic read-back is on) speak it once. `key` makes sure a re-render never repeats it. */
  const say = useCallback(async (text: LocalizedText, lang: Language, key: string): Promise<TtsOutcome | 'skipped'> => {
    setAssistantSaid(text)
    setAssistantLang(lang)
    if (!settingsRef.current.speakReplies) return 'skipped'
    const plan = readbackPlan(lang, text)
    return tts.speak({ key, text: plan.text, lang: plan.lang, voiceUri: settingsRef.current.voiceUris?.[plan.lang], rate: settingsRef.current.voiceRate })
  }, [])

  const apply = useCallback(async (res: InterpretResponse, lang: Language, id: string, text: string, opts: TranscriptOpts) => {
    if (!isCurrent(id)) return
    if (res.intent === 'conflict') {
      // Different vehicle number + new work: the open draft is left EXACTLY as it was and the mechanic is asked.
      setConflict({ id, text, heardNumber: res.vehicle_number ?? '', meta: opts.meta, requested: opts.requested ?? settingsRef.current.language, source: opts.source ?? 'voice' })
      setStage(draftRef.current ? 'confirming' : 'idle')
      await say(res.speak, lang, `${id}:conflict`)
      return
    }
    if (res.draft) {
      setDraft(res.draft)
      setIssues(res.issues)
      setCanConfirm(res.can_confirm)
      if (res.intent === 'draft') requestId.current = newRequestId() // a brand-new draft gets a fresh idempotency key
      persist(res.draft, res.issues, res.can_confirm)
      const plate = res.draft.vehicle_number
      const flagged = !!plate && res.issues.some((i) => i.code === 'check_registration')
      const cur = plateCheckRef.current
      if (res.intent === 'draft') setPlateCheck(flagged ? { plate: plate!, acknowledged: false } : null)
      else if (flagged) setPlateCheck(cur && cur.plate === plate ? cur : { plate: plate!, acknowledged: false })
      else if (cur && cur.plate !== plate) setPlateCheck(null) // the number changed without needing a check (it was written out)
      setStage('confirming')
    } else {
      setStage(draftRef.current ? 'confirming' : 'idle')
    }
    const outcome = await say(res.speak, lang, id)
    if (res.intent !== 'confirm' && outcome !== 'duplicate') readbackAudible.current = outcome === 'ended'
    if (!isCurrent(id)) return // superseded while reading back: do not save or reopen the microphone on stale information
    if (res.intent === 'confirm') {
      const pc = plateCheckRef.current
      if (pc && !pc.acknowledged) {
        if (readbackAudible.current) setPlateCheck({ ...pc, acknowledged: true }) // the number was really read aloud, digit by digit, and the mechanic said yes
        else {
          setError({ kind: 'rejected', message: 'Please check the vehicle number on screen and tick "The vehicle number is correct" before confirming.' })
          return
        }
      }
      await save()
      return
    }
    if (res.intent !== 'history' && outcome === 'ended' && settingsRef.current.autoListen) startListening() // only if the read-back finished (not if it was stopped, blocked or unavailable)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleTranscript = useCallback(async (text: string, o: TranscriptOpts) => {
    const { id } = o
    if (!isCurrent(id)) return
    const clean = text.trim()
    lastTranscript.current = clean
    const isNewDraft = !!o.forceNew || !draftRef.current
    const requested = o.requested ?? settingsRef.current.language
    const info = o.meta ? infoFromMeta(o.meta, requested) : o.keepInfo ? heardRef.current?.info ?? null : null
    setInterim('')
    setError(null)
    setConflict(null)
    setStage('processing')

    // ONE state update replaces text + metadata + proposals together: they always describe the same utterance.
    if (o.keepOriginal) {
      setUsedText(clean)
      setHeard((h) => (h ? { ...h, id, stale: false } : { id, text: clean, source: 'typed', role: 'job', info, corrections: [], stale: false }))
    } else {
      if (isNewDraft) { originalRef.current = clean; setTranscript(clean); setUsedText(null) }
      setHeard({
        id, text: clean, source: o.source ?? 'voice', role: isNewDraft ? 'job' : 'reply', info,
        corrections: isNewDraft ? o.meta?.corrections ?? [] : [], stale: false,
      })
      if (isNewDraft && !o.meta?.corrections && typeof api.corrections === 'function') {
        // Vocabulary proposals only - the original transcript is never edited without the mechanic's say-so.
        api.corrections(clean)
          .then((c) => { if (isCurrent(id)) setHeard((h) => (h && h.id === id ? { ...h, corrections: c } : h)) })
          .catch(() => undefined)
      }
    }
    const lang: Language = languageFromDetected(o.meta?.detectedLanguage) ?? (requested === 'auto' ? 'hi-IN' : requested)
    try {
      const res = await api.interpret({
        transcript: clean,
        language: lang,
        stage: isNewDraft ? 'idle' : 'confirming',
        draft: isNewDraft ? null : draftRef.current,
        vehicle_number: draftRef.current?.vehicle_number ?? undefined,
      })
      if (!isCurrent(id)) return // a newer utterance arrived while this one was being interpreted
      await apply(res, lang, id, clean, { ...o, requested })
    } catch (e) {
      if (!isCurrent(id)) return
      // Transcription already succeeded: the transcript (and recording) are kept; only interpretation failed.
      const why = e instanceof Error ? e.message : 'Something went wrong.'
      setError({ kind: 'extraction', message: `I have your transcript, but could not turn it into a job card: ${why} Your words are kept - retry, edit the transcript, or type the job.` })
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
    tts.stop()
    listener.current?.cancel()
    const id = beginUtterance() // from here on only THIS recording may change the screen
    setHeard((h) => (h ? { ...h, stale: true } : h)) // the text on screen now belongs to the previous recording - say so
    setConflict(null)
    setStage('listening')
    setMicActive(false)
    listener.current = startCapture(res, {
      onActive: () => { if (isCurrent(id)) setMicActive(true) },
      onInterim: (t) => { if (isCurrent(id)) setInterim(t) },
      onProgress: (ms, lv) => { if (isCurrent(id)) { setElapsedMs(ms); setLevel(lv) } },
      onUploading: () => { if (isCurrent(id)) { setMicActive(false); setStage('transcribing') } },
      onAudio: (b, ms, rec) => { if (isCurrent(id)) { lastAudio.current = b; lastAudioMs.current = ms; lastRecording.current = rec; setHasAudio(true) } },
      onFinal: (text, meta) => {
        if (!isCurrent(id)) return
        setMicActive(false)
        void handleTranscript(text, { id, meta: meta ?? { provider: res.active }, requested: res.language, source: 'voice' })
      },
      onError: (kind, message) => {
        if (!isCurrent(id)) return
        setMicActive(false)
        setInterim('')
        setError({ kind, message })
        setStage(draftRef.current ? 'confirming' : 'idle') // the draft (and any recording) survives any recognition failure
      },
    }, id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Re-send the kept recording (optionally in another language) without asking the mechanic to speak again. */
  const retryTranscription = useCallback((language?: LanguageChoice) => {
    const blob = lastAudio.current
    if (!blob) { startListening(language); return }
    const id = beginUtterance()
    const requested = language ?? settingsRef.current.language
    setHeard((h) => (h ? { ...h, stale: true } : h))
    setError(null)
    setConflict(null)
    setStage('transcribing')
    void transcribeBlob(blob, requested, {
      onUploading: () => undefined,
      onFinal: (t, meta) => void handleTranscript(t, { id, meta, forceNew: true, requested, source: 'voice' }),
      onError: (kind, message) => { if (isCurrent(id)) { setError({ kind, message }); setStage(draftRef.current ? 'confirming' : 'idle') } },
    }, () => !isCurrent(id), { durationMs: lastAudioMs.current, utteranceId: id, recording: lastRecording.current })
  }, [handleTranscript, startListening])

  /** Remember what the mechanic changed - visibly (a note with Undo), never silently, and never blocking the flow. */
  const remember = useCallback((p: Promise<RememberResult>) => {
    p.then((r) => {
      if (r.remembered.length) setRemembered((cur) => [...r.remembered.map((m) => ({ id: m.id, original: m.original, corrected: m.corrected })), ...cur.filter((c) => !r.remembered.some((m) => m.id === c.id))])
    }).catch(() => undefined)
  }, [])
  const undoRemembered = useCallback((id: number) => {
    setRemembered((cur) => cur.filter((m) => m.id !== id))
    if (typeof api.forget === 'function') void api.forget(id).catch(() => undefined)
  }, [])
  const memoryLanguage = () => heardRef.current?.info?.detectedLanguage ?? (settingsRef.current.language === 'auto' ? undefined : settingsRef.current.language)

  const acceptCorrections = useCallback((chosen: Correction[]) => {
    if (!chosen.length || heardRef.current?.role !== 'job') return
    const fresh = chosen.filter((c) => c.source !== 'memory') // memory suggestions are already remembered
    if (fresh.length && typeof api.remember === 'function') remember(api.remember(fresh.map((c) => ({ original: c.heard, corrected: c.suggestion })), memoryLanguage()))
    let text = originalRef.current
    for (const c of [...chosen].sort((a, b) => b.start - a.start)) text = text.slice(0, c.start) + c.suggestion + text.slice(c.end)
    setHeard((h) => (h ? { ...h, corrections: h.corrections.filter((c) => !chosen.includes(c)) } : h))
    void handleTranscript(text, { id: beginUtterance(), forceNew: true, keepOriginal: true, keepInfo: true }) // the original stays exactly as heard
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
      setConflict(null)
      setPlateCheck(null)
      lastAudio.current = null
      setHasAudio(false)
      if (job.spoken_confirmation) await say(job.spoken_confirmation, concrete(), `saved-${job.id}`) // only after the server confirmed the save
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
  const confirmByTap = useCallback(() => {
    const pc = plateCheckRef.current
    if (canConfirm && (!pc || pc.acknowledged)) void save()
  }, [canConfirm, save])
  const acknowledgePlate = useCallback(() => setPlateCheck((pc) => (pc ? { ...pc, acknowledged: true } : pc)), [])

  const stopListening = useCallback(() => listener.current?.stop(), [])
  const cancelListening = useCallback(() => {
    activeId.current = '' // nothing from the cancelled recording may arrive later
    listener.current?.cancel()
    setMicActive(false)
    setInterim('')
    setHeard((h) => (h ? { ...h, stale: false } : h)) // the earlier text is the latest valid one again
    setStage(draftRef.current ? 'confirming' : 'idle')
  }, [])

  /** Run extraction again on the last utterance (e.g. after a server hiccup). Same words, same engine metadata. */
  const retryLast = useCallback(() => {
    if (lastTranscript.current) void handleTranscript(lastTranscript.current, { id: beginUtterance(), keepInfo: true, source: heardRef.current?.source })
  }, [handleTranscript])
  /** The mechanic corrected the words by hand: rebuild the draft from them. The engine's original text stays visible. */
  const editTranscript = useCallback((text: string) => {
    if (!text.trim()) return
    const before = usedTextRef.current ?? heardRef.current?.text
    if (before && typeof api.rememberFromEdit === 'function') remember(api.rememberFromEdit(before, text.trim(), memoryLanguage())) // only changed phrases are kept
    void handleTranscript(text, { id: beginUtterance(), forceNew: true, keepOriginal: true, keepInfo: true })
  }, [handleTranscript, remember])
  const submitText = useCallback((text: string) => {
    if (!text.trim()) return
    listener.current?.cancel() // typing replaces any recording still in progress or in flight
    setMicActive(false)
    void handleTranscript(text, { id: beginUtterance(), source: 'typed' })
  }, [handleTranscript])

  /** The mechanic chose "start a new job from this": the open draft is replaced by one built from what was just said. */
  const startNewFromConflict = useCallback(() => {
    const c = conflictRef.current
    if (!c) return
    void handleTranscript(c.text, { id: beginUtterance(), meta: c.meta, forceNew: true, requested: c.requested, source: c.source })
  }, [handleTranscript])
  /** "Keep the current job": nothing changes. */
  const keepCurrentJob = useCallback(() => setConflict(null), [])

  /** Hand-edit the plate / model / items, then let the server re-validate (no silent corrections). */
  const editDraft = useCallback(async (patch: Partial<DraftJob>) => {
    const d = draftRef.current
    if (!d) return
    const next = { ...d, ...patch }
    const before = d.vehicle_model, after = next.vehicle_model
    if (before && after && before.trim().toLowerCase() !== after.trim().toLowerCase() && typeof api.logFieldEdit === 'function') {
      void api.logFieldEdit('vehicle_model', before, after, memoryLanguage()).catch(() => undefined) // audit trail only; never blocks the edit
    }
    try {
      const res = await api.preview({ draft: next, language: concrete() })
      setDraft(res.draft)
      setIssues(res.issues)
      setCanConfirm(res.can_confirm)
      persist(res.draft, res.issues, res.can_confirm)
      setPlateCheck((pc) => (pc && pc.plate === res.draft.vehicle_number ? pc : null)) // a number the mechanic typed needs no further check
      setError(null)
    } catch (e) {
      setError({ kind: 'backend', message: e instanceof Error ? e.message : 'Could not validate the change.' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist])

  const discard = useCallback(() => {
    activeId.current = '' // drop anything still in flight
    listener.current?.cancel()
    tts.reset()
    readbackAudible.current = false
    persist(null, [], false)
    setDraft(null)
    setIssues([])
    setCanConfirm(false)
    setTranscript('')
    setUsedText(null)
    originalRef.current = ''
    setHeard(null)
    setConflict(null)
    setPlateCheck(null)
    setRemembered([])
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
    stage, micActive, draft, issues, canConfirm, transcript, usedText, heard, conflict, plateCheck, remembered, interim, elapsedMs, level, assistantSaid, assistantLang,
    error, saved, wasRestored, hasAudio, resolution,
    startListening: () => startListening(), stopListening, cancelListening, submitText, editTranscript, confirmByTap, editDraft, discard, retryLast,
    retryTranscription, retryInLanguage: (l: LanguageChoice) => (hasAudio ? retryTranscription(l) : startListening(l)),
    acceptCorrections, startNewFromConflict, keepCurrentJob, acknowledgePlate, undoRemembered, dismissRemembered: () => setRemembered([]),
    dismissError: () => setError(null),
    errorFromRecognition,
    languageInfo,
  }
}
