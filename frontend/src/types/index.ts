export type Language = 'gu-IN' | 'hi-IN' | 'en-IN'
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

export type Intent = 'draft' | 'confirm' | 'reject' | 'update' | 'unclear' | 'history'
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
export interface Stats { confirmed: number; in_progress: number; completed: number; today: number }

export type VoiceStage = 'idle' | 'listening' | 'processing' | 'confirming' | 'saving' | 'saved'
export type VoiceErrorKind =
  | 'unsupported' | 'permission' | 'no-speech' | 'no-microphone' | 'speech-network' | 'speech-language'
  | 'offline' | 'backend' | 'rejected' | 'unknown'
export interface VoiceError { kind: VoiceErrorKind; message: string }
