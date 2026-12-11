import { atom } from 'jotai'
import type { RunHistory } from './path-planner'
import { atomWithStorage } from 'jotai/utils'

export const ZOOM_MIN = 0.15
export const ZOOM_MAX = 2

function readLocal(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocal(key: string, value: string) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}

function removeLocal(key: string) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}

const zoomStorage = {
  getItem: (key: string, initialValue: number): number => {
    const stored = readLocal(key)
    if (stored === null) return initialValue
    const value = Number(stored)
    return Number.isFinite(value) && value >= ZOOM_MIN && value <= ZOOM_MAX
      ? value
      : initialValue
  },
  setItem: (key: string, value: number) => writeLocal(key, String(value)),
  removeItem: removeLocal,
}

const progressStorage = {
  getItem: (key: string, initialValue: string[]): string[] => {
    const stored = readLocal(key)
    if (stored === null) return initialValue
    try {
      const value: unknown = JSON.parse(stored)
      if (!Array.isArray(value)) return initialValue
      return value.filter((item): item is string => typeof item === 'string')
    } catch {
      return initialValue
    }
  },
  setItem: (key: string, value: string[]) => writeLocal(key, JSON.stringify(value)),
  removeItem: removeLocal,
}

// getOnInit stays off so the server and the first client render always start
// from the same defaults; atomWithStorage reads localStorage after mounting.
export const zoomAtom = atomWithStorage('clannad:zoom', 1, zoomStorage)
export const progressAtom = atomWithStorage<string[]>('clannad:progress', [], progressStorage)

export const plannerModuleAtom = atom<typeof import('./planner-panel')>()
export const plannerTargetAtom = atom('')
export const plannerOverlayAtom = atom(true)
export const plannerHistoryAtom = atom<RunHistory>({})
export const plannerChecklistAtom = atom<string[]>([])
