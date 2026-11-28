import type { DraftItem, JobStatus, RepairItem } from '../types'

export const rupees = (n: number | null | undefined) =>
  n === null || n === undefined ? 'Price needed' : `₹${n.toLocaleString('en-IN')}`

export function formatRegistration(compact: string | null | undefined): string {
  if (!compact) return ''
  const m = /^([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})$/.exec(compact)
  return m ? m.slice(1).join(' ') : compact
}

export const itemLabel = (i: Pick<DraftItem | RepairItem, 'name' | 'placement'>) =>
  i.placement ? `${i.name} (${i.placement})` : i.name

export const STATUS_LABEL: Record<JobStatus | 'draft', string> = {
  draft: 'Draft - not saved',
  confirmed: 'Confirmed',
  in_progress: 'In progress',
  completed: 'Completed',
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function newRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
