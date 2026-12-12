import type { LangKey } from './language'

let registration: Promise<ServiceWorkerRegistration> | undefined

export async function activeOfflineWorker(): Promise<ServiceWorker | undefined> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  if (workers.controller) return workers.controller
  registration ??= workers.register('/sw.js', { updateViaCache: 'none' }).catch(error => {
    registration = undefined
    throw error
  })
  const registered = await registration
  if (registered.active) return registered.active
  const installing = registered.installing ?? registered.waiting
  if (!installing) throw new Error('The offline worker did not install')
  return new Promise((resolve, reject) => {
    const check = () => {
      if (installing.state === 'activated' || installing.state === 'redundant') {
        installing.removeEventListener('statechange', check)
        if (installing.state === 'activated') resolve(installing)
        else {
          registration = undefined
          reject(new Error('The offline worker did not activate'))
        }
      }
    }
    installing.addEventListener('statechange', check)
    check()
  })
}

type Status = { type: 'status' | 'error'; savedAt: number | null }
type Progress = { type: 'progress'; completed: number; total: number }

export function contactOfflineWorker(
  worker: ServiceWorker,
  type: 'status' | 'save' | 'clear',
  lang: LangKey,
  onMessage: (response: Status | Progress) => void,
) {
  const channel = new MessageChannel()
  let timer: ReturnType<typeof setTimeout>
  const disconnect = () => {
    clearTimeout(timer)
    channel.port1.close()
  }
  const renew = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      disconnect()
      onMessage({ type: 'error', savedAt: null })
    }, 30_000)
  }
  channel.port1.onmessage = (event: MessageEvent<(Status | Progress) & { lang?: LangKey }>) => {
    // A previous build may still control this page. Its dedicated port is locale-specific.
    if (event.data.lang && event.data.lang !== lang) return
    if (event.data.type === 'progress') renew()
    else disconnect()
    onMessage(event.data)
  }
  worker.postMessage({ type, lang }, [channel.port2])
  renew()
  return disconnect
}
