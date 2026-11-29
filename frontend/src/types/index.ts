export type Language = 'gu-IN' | 'hi-IN' | 'en-IN' | 'mr-IN' | 'bn-IN' | 'ta-IN' | 'te-IN' | 'kn-IN' | 'ml-IN' | 'pa-IN'
/** What the user picks in the UI: a concrete language, or let a capable engine detect it. */
export type LanguageChoice = Language | 'auto'
export type ProviderChoice = 'auto' | 'browser' | 'server'
export type ThemeChoice = 'system' | 'light' | 'dark'
export type Placement = 'front' | 'rear'
export type ItemKind = 'issue' | 'part' | 'labour'
export type JobStatus = 'confirmed' | 'in_progress' | 'completed'

export interface LocalizedText { en: string; hi: string; gu: string }

export interface Issue { code: string; severity: 'blocking' | 'warning'; message: LocalizedText }

export interface DraftItem {
  key: string | null
  name: string
  kind: ItemKind
  placement: Placement | null
  quantity: number
  unit_price: number | null
}

export interface DraftJob {
  vehicle_number: string | null
  vehicle_model: string | null
  items: DraftItem[]
  transcript: string
  language: Language | null
  status: 'draft'
  confirmed: boolean
}

export interface PreviewResponse { draft: DraftJob; issues: Issue[]; can_confirm: boolean; speak: LocalizedText }

export type Intent = 'draft' | 'confirm' | 'reject' | 'update' | 'unclear' | 'history' | 'conflict'
export interface InterpretResponse {
  intent: Intent
  draft: DraftJob | null
  issues: Issue[]
  can_confirm: boolean
  speak: LocalizedText
  vehicle_number: string | null
}

export interface RepairItem {
  id: number
  name: string
  kind: ItemKind
  placement: Placement | null
  quantity: number
  unit_price: number | null
  catalog_key: string | null
  line_total: number | null
}

export interface Job {
  id: number
  job_number: string
  status: JobStatus
  vehicle_number: string
  vehicle_model: string | null
  transcript: string
  notes: string
  is_demo: boolean
  items: RepairItem[]
  created_at: string
  updated_at: string
  completed_at: string | null
  spoken_confirmation: LocalizedText | null
}

export interface JobSummary {
  id: number
  job_number: string
  status: JobStatus
  vehicle_number: string
  vehicle_model: string | null
  summary: string
  created_at: string
  is_demo: boolean
}

export interface EstimateLine { name: string; quantity: number; unit_price: number | null; line_total: number | null }
export interface Estimate {
  job_id: number
  job_number: string
  garage_name: string
  vehicle_number: string
  vehicle_model: string | null
  status: JobStatus
  reported_issues: string[]
  parts: EstimateLine[]
  labour: EstimateLine[]
  parts_total: number
  labour_total: number
  subtotal: number
  unpriced: string[]
  is_final_invoice: boolean
  blocked_reason: string | null
  prices_are_demo: boolean
}

export interface VehicleHistory { registration: string; model: string | null; jobs: Job[]; summary: LocalizedText }
export interface PriceItem { key: string; name: string; kind: 'part' | 'labour'; unit_price: number; is_demo: boolean }
export interface Stats {
  confirmed: number
  in_progress: number
  completed: number
  today: number
  /** Whole rupees. Only present when it comes from completed, non-demo, fully priced jobs at the garage's OWN prices. */
  revenue?: number | null
  revenue_jobs?: number
  /** Why there is no revenue figure (shown instead of an invented number). */
  revenue_note?: string | null
}

export type VoiceStage = 'idle' | 'listening' | 'transcribing' | 'processing' | 'confirming' | 'saving' | 'saved'
export type VoiceErrorKind =
  | 'unsupported' | 'permission' | 'no-speech' | 'no-microphone' | 'speech-network' | 'speech-language'
  | 'offline' | 'backend' | 'rejected' | 'server-speech' | 'too-long' | 'extraction' | 'unknown'
export interface VoiceError { kind: VoiceErrorKind; message: string }

export interface Correction {
  heard: string
  suggestion: string
  start: number
  end: number
  reason: string
  /** builtin = the vocabulary file; memory = the mechanic's own saved correction */
  source?: 'builtin' | 'memory'
  category?: string
  memory_id?: number | null
}

/** A saved "heard X, meant Y" pair. Local only; never trains a model. */
export interface MemoryRow {
  id: number
  original: string
  corrected: string
  language: string | null
  category: 'vehicle' | 'part' | 'service' | 'complaint' | 'term' | 'other'
  source: 'edit' | 'suggestion' | 'manual'
  active: boolean
  use_count: number
  created_at: string
  last_used_at: string
}
export interface RememberResult { remembered: MemoryRow[]; skipped: { original: string; corrected: string; reason: string }[] }

export interface VocabLabel { key: string; en: string; hi: string; gu: string }

/** A word the mechanic added: a vehicle model, part, service or complaint, with other ways it is said. */
export interface CustomTerm {
  id: number
  category: 'vehicle' | 'part' | 'service' | 'complaint'
  name: string
  brand: string | null
  aliases: string[]
  active: boolean
  created_at: string
}

/** One entry of the correction audit trail. A forgotten correction can be restored from here. */
export interface MemoryEvent {
  id: number
  correction_id: number | null
  action: 'created' | 'enabled' | 'disabled' | 'deleted' | 'restored' | 'field_edit'
  original: string
  corrected: string
  language: string | null
  category: string
  source: string
  at: string
}
export interface VocabularySummary {
  version: number
  source: string
  warnings: string[]
  vehicles: { brand: string; model: string }[]
  parts: VocabLabel[]
  services: VocabLabel[]
  complaints: VocabLabel[]
  terms: { en: string; hinglish: string; hi: string; gu: string; category: string }[]
  known_mishearings: number
  confusions: { heard: string; meant: string; lang: string; category: string }[]
  keyterm_limits: { max_terms: number; max_chars: number }
  /** Exactly the hints that would be sent to the speech engine. */
  keyterms_sent_to_sarvam: string[]
}

export interface SpeechProviderInfo {
  id: string
  label: string
  kind: 'browser' | 'local' | 'cloud'
  available: boolean
  reason: string
  runs_on: string
  supports_auto_detect: boolean
  supports_code_switching: string
  server_side: boolean
  languages_claimed: string[]
  tested_languages: string[]
}
export interface ProvidersResponse {
  providers: SpeechProviderInfo[]
  server_transcription_available: boolean
  /** SPEECH_PROVIDER on the server (default 'sarvam'); may be configured but unusable, e.g. no API key. */
  default_provider: string
  languages: string[]
  max_upload_bytes: number
  note: string
}
/** Facts about one recording as the browser reports them. Sample rate/channels describe the capture stream, not the encoded file. */
export interface RecordingInfo { mimeType: string; bytes: number; durationMs?: number; sampleRate?: number; channels?: number; sha256?: string }

/** What the server received and forwarded, so the browser can verify it is the audio it recorded. */
export interface AudioIntegrity {
  received_bytes: number
  received_sha256: string
  content_type_received: string
  container: string
  duration_ms_reported: number | null
  sent_bytes: number | null
  sent_sha256: string | null
  sent_filename: string | null
  sent_content_type: string | null
  sent_matches_received: boolean | null
  client_matches_received: boolean | null
  wav: { sample_rate: number; channels: number; bits_per_sample: number; seconds: number } | null
}

export interface TranscribeResponse {
  status: string
  /** Echo of the id the browser gave this recording: a reply is only used for the recording it belongs to. */
  utterance_id: string | null
  /** The language_code actually sent to the engine ('unknown' = auto-detect). */
  language_sent: string | null
  audio: AudioIntegrity | null
  transcript: string
  provider: string
  model: string | null
  mode: string | null
  request_id: string | null
  /** Language-ID probability from the engine - NOT a word-accuracy score. */
  language_probability: number | null
  language_requested: string
  detected_language: string | null
  confidence: number | null
  duration_ms: number
  warnings: string[]
  proposed_corrections: Correction[]
}
export interface RegistrationParse {
  status: 'valid' | 'invalid' | 'partial' | 'missing' | 'ambiguous'
  /** check = rebuilt from spoken words, so the mechanic should verify it */
  confidence?: 'high' | 'check'
  original: string
  normalized: string | null
  formatted: string | null
  interpreted: string | null
  parts: Record<string, string>
  problems: string[]
}

/** What the server's own text-to-speech voice (Sarvam Bulbul, used for Gujarati) can do. Never contains the key. */
export interface TtsInfo { available: boolean; reason: string; provider: string; model: string; languages: string[]; max_chars: number }
