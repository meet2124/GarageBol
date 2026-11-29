import type {
  Correction, DraftJob, Estimate, InterpretResponse, Job, JobSummary, Language, PreviewResponse, PriceItem, ProvidersResponse, RegistrationParse, Stats,
  TranscribeResponse, VehicleHistory,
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

export const api = {
  health: () => request<{ status: string; speech_provider: string; server_speech_providers?: string[] }>('/health'),
  speechProviders: () => request<ProvidersResponse>('/speech/providers'),
  corrections: (transcript: string) => request<Correction[]>('/speech/corrections', { method: 'POST', ...json({ transcript }) }),
  parseRegistration: (text: string) => request<RegistrationParse>('/registration/parse', { method: 'POST', ...json({ text }) }),
  /** Upload a recording. Multipart, so no JSON content-type header. */
  transcribe: async (audio: Blob, language: string, provider = 'auto'): Promise<TranscribeResponse> => {
    const form = new FormData()
    form.append('audio', audio, `recording.${audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm'}`)
    form.append('language', language)
    form.append('provider', provider)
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
