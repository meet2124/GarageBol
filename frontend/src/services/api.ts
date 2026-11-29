import type {
  Correction, CustomTerm, DraftJob, Estimate, InterpretResponse, Job, JobSummary, Language, MemoryEvent, MemoryRow, PreviewResponse, PriceItem, ProvidersResponse, RegistrationParse,
  RememberResult, Stats, TranscribeResponse, TtsInfo, VehicleHistory, VocabularySummary,
} from '../types'

export class ApiError extends Error {
  constructor(
    public kind: 'network' | 'http',
    message: string,
    public status = 0,
    public code = '',
  ) {
    super(message)
  }
}

function describe(detail: unknown): { code: string; message: string } {
  if (typeof detail === 'string') return { code: '', message: detail }
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const d = detail as { code?: string; message?: string }
    return { code: d.code ?? '', message: d.message ?? 'Request failed' }
  }
  if (Array.isArray(detail)) {
    return { code: 'validation', message: detail.map((e: { msg?: string }) => e.msg).filter(Boolean).join('; ') || 'Invalid input' }
  }
  return { code: '', message: 'Request failed' }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    })
  } catch {
    throw new ApiError('network', 'Cannot reach the GarageBol server. Check your connection; your draft is kept.')
  }
  if (!res.ok) {
    let body: { detail?: unknown } = {}
    try { body = await res.json() } catch { /* non-JSON error (e.g. proxy 502) */ }
    if (res.status >= 502 && !body.detail) {
      throw new ApiError('network', 'The GarageBol server is not responding. Your draft is kept; try again shortly.', res.status)
    }
    const { code, message } = describe(body.detail)
    throw new ApiError('http', message, res.status, code)
  }
  return (await res.json()) as T
}

const json = (body: unknown) => ({ body: JSON.stringify(body) })

/** DELETE endpoints answer 204 (no body), so they cannot go through `request`. */
async function remove(path: string, what: string): Promise<void> {
  const res = await fetch(`/api${path}`, { method: 'DELETE' }).catch(() => null)
  if (!res || !res.ok) throw new ApiError(res ? 'http' : 'network', `Could not remove ${what}.`, res?.status ?? 0)
}

export const api = {
  health: () => request<{ status: string; speech_provider: string; server_speech_providers?: string[] }>('/health'),
  speechProviders: () => request<ProvidersResponse>('/speech/providers'),
  ttsInfo: () => request<TtsInfo>('/speech/tts'),
  /** Server-side speech (Gujarati). Resolves to playable WAV audio; rejects with an ApiError whose message is safe to show. */
  async synthesize(text: string, language: Language, pace: number | undefined, signal?: AbortSignal): Promise<Blob> {
    let res: Response
    try {
      res = await fetch('/api/speech/synthesize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, language, pace }), signal })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new ApiError('network', 'Cannot reach the GarageBol server, so the Gujarati voice is unavailable.')
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { detail?: unknown }
      const d = describe(body.detail)
      throw new ApiError('http', d.message, res.status, d.code)
    }
    return res.blob()
  },
  corrections: (transcript: string) => request<Correction[]>('/speech/corrections', { method: 'POST', ...json({ transcript }) }),
  /** Correction memory: everything is local, visible and undoable. */
  memory: () => request<MemoryRow[]>('/corrections'),
  rememberFromEdit: (original_text: string, corrected_text: string, language?: string) =>
    request<RememberResult>('/corrections/from-edit', { method: 'POST', ...json({ original_text, corrected_text, language }) }),
  remember: (items: { original: string; corrected: string }[], language?: string) =>
    request<RememberResult>('/corrections', { method: 'POST', ...json({ items, language, source: 'suggestion' }) }),
  setMemoryActive: (id: number, active: boolean) => request<MemoryRow>(`/corrections/${id}`, { method: 'PATCH', ...json({ active }) }),
  forget: (id: number) => remove(`/corrections/${id}`, 'that correction'),
  memoryEvents: (limit = 60) => request<MemoryEvent[]>(`/corrections/events?limit=${limit}`),
  restoreCorrection: (eventId: number) => request<MemoryRow>(`/corrections/events/${eventId}/restore`, { method: 'POST' }),
  clearMemoryEvents: () => remove('/corrections/events', 'the history'),
  logFieldEdit: (field: 'vehicle_model' | 'item', original: string, corrected: string, language?: string) =>
    request<{ logged: boolean }>('/corrections/field-edit', { method: 'POST', ...json({ field, original, corrected, language }) }),
  /** The mechanic's own workshop words. */
  customTerms: () => request<CustomTerm[]>('/vocabulary/terms'),
  addTerm: (t: { category: CustomTerm['category']; name: string; brand?: string | null; aliases: string[] }) => request<CustomTerm>('/vocabulary/terms', { method: 'POST', ...json(t) }),
  editTerm: (id: number, patch: { name?: string; brand?: string | null; aliases?: string[]; active?: boolean }) => request<CustomTerm>(`/vocabulary/terms/${id}`, { method: 'PATCH', ...json(patch) }),
  deleteTerm: (id: number) => remove(`/vocabulary/terms/${id}`, 'that term'),
  vocabulary: () => request<VocabularySummary>('/vocabulary'),
  parseRegistration: (text: string) => request<RegistrationParse>('/registration/parse', { method: 'POST', ...json({ text }) }),
  /** Upload a recording. Multipart, so no JSON content-type header. */
  transcribe: async (audio: Blob, language: string, provider = 'auto', opts: { durationMs?: number; mode?: string; utteranceId?: string; clientSha256?: string } = {}): Promise<TranscribeResponse> => {
    const form = new FormData()
    form.append('audio', audio, `recording.${audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm'}`)
    form.append('language', language)
    form.append('provider', provider)
    if (opts.durationMs != null) form.append('duration_ms', String(Math.round(opts.durationMs))) // lets the server refuse >30 s before uploading anywhere
    if (opts.mode) form.append('mode', opts.mode)
    if (opts.utteranceId) form.append('utterance_id', opts.utteranceId) // echoed back: ties the reply to this exact recording
    if (opts.clientSha256) form.append('client_sha256', opts.clientSha256) // the server refuses audio that is not byte-identical
    let res: Response
    try {
      res = await fetch('/api/speech/transcribe', { method: 'POST', body: form })
    } catch {
      throw new ApiError('network', 'The upload did not reach the server. Your recording is kept - retry.')
    }
    if (!res.ok) {
      let body: { detail?: unknown } = {}
      try { body = await res.json() } catch { /* proxy error page */ }
      const { code, message } = describe(body.detail)
      throw new ApiError(res.status >= 502 && !body.detail ? 'network' : 'http', message === 'Request failed' ? `Transcription failed (HTTP ${res.status}).` : message, res.status, code)
    }
    return (await res.json()) as TranscribeResponse
  },
  stats: () => request<Stats>('/stats'),
  garage: () => request<{ name: string }>('/garage'),
  renameGarage: (name: string) => request<{ name: string }>('/garage', { method: 'PATCH', ...json({ name }) }),

  interpret: (p: { transcript: string; language: Language; stage: 'idle' | 'confirming'; draft: DraftJob | null; vehicle_number?: string }) =>
    request<InterpretResponse>('/voice/interpret', { method: 'POST', ...json(p) }),
  preview: (p: { draft: DraftJob; language: Language }) =>
    request<PreviewResponse>('/jobs/preview', { method: 'POST', ...json(p) }),

  createJob: (client_request_id: string, draft: DraftJob) =>
    request<Job>('/jobs', { method: 'POST', ...json({ client_request_id, confirmed: true, draft }) }),
  listJobs: (q = '', status = '') => {
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (status) p.set('status', status)
    return request<JobSummary[]>(`/jobs?${p}`)
  },
  getJob: (id: number | string) => request<Job>(`/jobs/${id}`),
  updateJob: (id: number, body: Partial<{ vehicle_model: string; notes: string; status: 'confirmed' | 'in_progress'; items: unknown[] }>) =>
    request<Job>(`/jobs/${id}`, { method: 'PATCH', ...json(body) }),
  completeJob: (id: number) => request<Job>(`/jobs/${id}/complete`, { method: 'POST' }),
  estimate: (id: number | string) => request<Estimate>(`/jobs/${id}/estimate`),
  vehicleHistory: (registration: string) => request<VehicleHistory>(`/vehicles/${encodeURIComponent(registration)}/history`),

  priceList: () => request<PriceItem[]>('/price-list'),
  savePrice: (item: Omit<PriceItem, 'is_demo'>) => request<PriceItem>('/price-list', { method: 'PUT', ...json(item) }),
}

export const pdfUrl = (id: number, kind: 'estimate' | 'invoice') => `/api/jobs/${id}/${kind}.pdf`
