import { useEffect, useState } from 'react'
import { api } from '../services/api'
import type { VocabularySummary } from '../types'

let cache: Promise<VocabularySummary | null> | null = null

/** The workshop vocabulary, fetched once per page load. Missing/failed = null: every screen works without it. */
export function loadVocabulary(): Promise<VocabularySummary | null> {
  if (!cache) {
    cache = typeof api.vocabulary === 'function'
      ? api.vocabulary().catch(() => { cache = null; return null })
      : Promise.resolve(null)
  }
  return cache
}
export const resetVocabularyCache = () => { cache = null }

export function useVocabulary(): VocabularySummary | null {
  const [vocab, setVocab] = useState<VocabularySummary | null>(null)
  useEffect(() => {
    let live = true
    void loadVocabulary().then((v) => { if (live) setVocab(v) })
    return () => { live = false }
  }, [])
  return vocab
}

export const brandOf = (vocab: VocabularySummary | null, model: string | null | undefined): string | null =>
  (model && vocab?.vehicles.find((v) => v.model === model)?.brand) || null
