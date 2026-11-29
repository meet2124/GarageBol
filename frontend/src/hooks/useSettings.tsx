import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LanguageChoice, ProviderChoice, ProvidersResponse, ThemeChoice } from '../types'
import { api } from '../services/api'

interface Settings {
  language: LanguageChoice
  provider: ProviderChoice
  theme: ThemeChoice
  /** Read the job back aloud automatically after it is understood. */
  speakReplies: boolean
  autoListen: boolean
  /** Speaking speed for the read-back (0.6 slow - 1.4 fast). */
  voiceRate: number
  /** Chosen voice per language (a voiceURI); empty = the first matching voice. */
  voiceUris: Record<string, string>
}

const KEY = 'garagebol.settings'
// Light is the default on purpose: GarageBol is a bright workspace with a dark navigation, not a dark app.
const DEFAULTS: Settings = { language: 'hi-IN', provider: 'auto', theme: 'light', speakReplies: true, autoListen: true, voiceRate: 0.95, voiceUris: {} }

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

interface Ctx extends Settings {
  update: (patch: Partial<Settings>) => void
  /** null until the server answers; stays null if the API is unreachable (browser speech still works). */
  server: ProvidersResponse | null
}
const SettingsContext = createContext<Ctx>({ ...DEFAULTS, update: () => {}, server: null })

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Settings>(load)
  const [server, setServer] = useState<ProvidersResponse | null>(null)

  const update = useCallback((patch: Partial<Settings>) => {
    setS((prev) => {
      const next = { ...prev, ...patch }
      try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage may be blocked */ }
      return next
    })
  }, [])

  useEffect(() => {
    if (s.theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', s.theme)
  }, [s.theme])

  useEffect(() => {
    let live = true
    const call = api.speechProviders
    if (typeof call === 'function') call().then((r) => live && setServer(r)).catch(() => undefined)
    return () => { live = false }
  }, [])

  const value = useMemo(() => ({ ...s, update, server }), [s, update, server])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
