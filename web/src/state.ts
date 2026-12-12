import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import type { RunHistory } from './path-planner'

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

function storage<T>(decode: (value: unknown, fallback: T) => T) {
  function getItem(key: string, fallback: T): T {
    const raw = readLocal(key)
    if (raw === null) return fallback
    try {
      return decode(JSON.parse(raw), fallback)
    } catch {
      return fallback
    }
  }
  return {
    getItem,
    setItem: (key: string, value: T) => writeLocal(key, JSON.stringify(value)),
    removeItem: removeLocal,
    subscribe(key: string, callback: (value: T) => void, fallback: T) {
      const refresh = (event: StorageEvent) => {
        if (event.key === key || event.key === null) callback(getItem(key, fallback))
      }
      window.addEventListener('storage', refresh)
      return () => window.removeEventListener('storage', refresh)
    },
  }
}

const zoomStorage = storage<number>((v, fallback) =>
  typeof v === 'number' && v >= ZOOM_MIN && v <= ZOOM_MAX ? v : fallback)
const booleanStorage = storage<boolean>((v, fallback) => typeof v === 'boolean' ? v : fallback)
const stringListStorage = storage<string[]>((v, fallback) => Array.isArray(v)
  ? [...new Set(v.filter((item): item is string => typeof item === 'string'))] : fallback)

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const nodeId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_]+_\d{4}$/.test(v)
const historyStorage = storage<RunHistory>((v, fallback) => {
  if (!record(v)) return fallback
  const history: RunHistory = {}
  if (nodeId(v.start)) history.start = v.start
  for (const scope of ['current', 'school'] as const) {
    const answers = v[scope]
    if (!record(answers)) continue
    const valid: Record<string, string | null> = {}
    for (const [key, answer] of Object.entries(answers)) {
      if (nodeId(key) && (answer === null || nodeId(answer))) valid[key] = answer
    }
    if (Object.keys(valid).length) history[scope] = valid
  }
  return history
})

type SaveSync = { fileName: string; syncedAt: number; orbs: number; schoolClears: number }
const syncStorage = storage<SaveSync | null>((v) => {
  if (!record(v)) return null
  const { fileName, syncedAt, orbs, schoolClears } = v
  const count = (n: unknown, max: number): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max
  return typeof fileName === 'string' && count(syncedAt, 8.64e15) && count(orbs, 13) && count(schoolClears, 12)
    ? { fileName, syncedAt, orbs, schoolClears } : null
})

// Read after mount so SSR and hydration start from the same defaults.
export const zoomAtom = atomWithStorage('clannad:zoom', 1, zoomStorage)
const storedProgress = atomWithStorage<string[]>('clannad:progress', [], stringListStorage)
export const progressAtom = atom(
  get => get(storedProgress),
  (get, set, update: string[] | ((current: string[]) => string[])) => {
    // A storage event from another tab may still be queued when the player clicks.
    set(storedProgress, typeof update === 'function'
      ? update(stringListStorage.getItem('clannad:progress', get(storedProgress))) : update)
  },
)
export const spoilerShieldAtom = atomWithStorage<boolean>('clannad:spoilerShield', true, booleanStorage)
export const routeFiltersAtom = atomWithStorage<string[]>('clannad:routeFilters', [], stringListStorage)
export const sidebarCollapsedAtom = atomWithStorage<boolean>('clannad:sidebarCollapsed', false, booleanStorage)

export type CompanionTab = 'plan' | 'progress'
export const companionTabAtom = atom<CompanionTab>('plan')
export const companionModuleAtom = atom<typeof import('./companion-panel')>()
export const plannerReplayAtom = atom('')
export type Panel = 'menu' | 'companion' | 'help' | 'reading' | null
export const guidePanelAtom = atom<Panel>(null)
export const plannerTargetAtom = atomWithStorage<string>('clannad:plannerTarget', '',
  storage<string>(v => nodeId(v) ? v : ''))
export const plannerOverlayAtom = atomWithStorage<boolean>('clannad:plannerOverlay', true, booleanStorage)
export const plannerHistoryAtom = atomWithStorage<RunHistory>('clannad:plannerHistory', {}, historyStorage)
export const plannerChecklistAtom = atomWithStorage<string[]>('clannad:plannerChecklist', [], stringListStorage)
export const lastSaveSyncAtom = atomWithStorage<SaveSync | null>('clannad:lastSaveSync', null, syncStorage)
export const saveRequestSeqAtom = atom(0)
export const saveReportAtom = atom<import('./companion-panel').LoadedSaveReport | null>(null)
export const saveErrorAtom = atom(false)
export const saveBusyAtom = atom(false)
