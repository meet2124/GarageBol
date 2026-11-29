import { useSyncExternalStore } from 'react'
import { tts, type TtsState } from '../services/tts'

/** Live state of the text-to-speech engine (speaking / paused / no voice ...). Re-renders only when it changes. */
export function useTts(): TtsState {
  return useSyncExternalStore((fn) => tts.subscribe(fn), () => tts.getState(), () => tts.getState())
}
