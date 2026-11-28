import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Language } from '../types'

interface Settings {
  language: Language
  speakReplies: boolean
  autoListen: boolean
}

const KEY = 'garagebol.settings'
const DEFAULTS: Settings = { language: 'hi-IN', speakReplies: true, autoListen: true }

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

interface Ctx extends Settings { update: (patch: Partial<Settings>) => void }
const SettingsContext = createContext<Ctx>({ ...DEFAULTS, update: () => {} })

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Settings>(load)
  const update = useCallback((patch: Partial<Settings>) => {
    setS((prev) => {
      const next = { ...prev, ...patch }
      try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage may be blocked */ }
      return next
    })
  }, [])
  const value = useMemo(() => ({ ...s, update }), [s, update])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
