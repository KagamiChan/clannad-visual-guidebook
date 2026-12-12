import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LANG_KEY, m, type Lang } from './i18n'
import { activeOfflineWorker, contactOfflineWorker } from './offline-client'

type State = {
  savedAt: number | null
  status: 'loading' | 'available' | 'busy' | 'error' | 'unavailable'
  progress?: { completed: number; total: number }
}

export function OfflineGuide({ lang }: { lang: Lang }) {
  return <OfflineStatus key={lang} lang={lang} />
}

function OfflineStatus({ lang }: { lang: Lang }) {
  const [state, setState] = useState<State>({ status: 'loading', savedAt: null })
  const worker = useRef<ServiceWorker>(null)
  const disconnect = useRef<() => void>(() => {})
  const locale = { locale: lang }

  function request(target: ServiceWorker, type: 'status' | 'save' | 'clear', language: Lang) {
    disconnect.current()
    disconnect.current = contactOfflineWorker(target, type, LANG_KEY[language], response => {
      if (response.type === 'progress') {
        setState(old => ({ ...old, status: 'busy', progress: response }))
      } else {
        setState({ status: response.type === 'error' ? 'error' : 'available', savedAt: response.savedAt })
      }
    })
  }

  useEffect(() => {
    let generation = 0
    const connect = async () => {
      const current = ++generation
      disconnect.current()
      worker.current = null
      setState({ status: 'loading', savedAt: null })
      try {
        const target = await activeOfflineWorker()
        if (current !== generation) return
        if (!target) {
          setState({ status: 'unavailable', savedAt: null })
          return
        }
        worker.current = target
        request(target, 'status', lang)
      } catch {
        if (current === generation) setState({ status: 'unavailable', savedAt: null })
      }
    }
    void connect()
    window.addEventListener('online', connect)
    navigator.serviceWorker?.addEventListener('controllerchange', connect)
    return () => {
      generation++
      window.removeEventListener('online', connect)
      disconnect.current()
      navigator.serviceWorker?.removeEventListener('controllerchange', connect)
    }
  }, [lang])

  function doAction(type: 'save' | 'clear') {
    const target = worker.current
    if (!target) return
    setState(old => ({ ...old, status: 'busy', progress: undefined }))
    try {
      request(target, type, lang)
    } catch {
      setState(old => ({ ...old, status: 'error' }))
    }
  }

  if (!import.meta.env.PROD) return null

  const busy = state.status === 'busy' || state.status === 'loading'
  const copy = state.progress
    ? m.ui_offline_progress(state.progress, locale)
    : state.status === 'busy'
      ? m.ui_offline_working({}, locale)
      : state.status === 'error'
        ? m.ui_offline_error({}, locale)
        : state.status === 'unavailable'
          ? m.ui_offline_unavailable({}, locale)
          : state.savedAt
            ? m.ui_offline_saved({}, locale)
            : m.ui_offline_hint({}, locale)

  return (
    <section className="offline-guide rounded-xl border border-[var(--border-soft)] bg-white p-3.5" data-offline-state={state.status} data-saved={Boolean(state.savedAt)}>
      <h3 className="m-0 flex items-center gap-1.5 text-[0.84rem] font-semibold text-foreground">
        <Download size={15} aria-hidden="true" className="shrink-0 text-[var(--accent-sky)]" />
        {m.ui_offline_title({}, locale)}
      </h3>
      <p className="my-2 text-xs leading-relaxed text-muted-foreground" role="status">{copy}</p>
      {state.progress && (
        <progress aria-label={m.ui_offline_title({}, locale)} className="mb-2 block h-2 w-full accent-[var(--accent-sky)]"
          value={state.progress.completed} max={state.progress.total} />
      )}
      {state.status !== 'unavailable' && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => doAction('save')}
            className="h-auto min-h-8 max-w-full whitespace-normal text-left">
            {state.savedAt ? m.ui_offline_refresh({}, locale) : m.ui_offline_save({}, locale)}
          </Button>
          {state.savedAt && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => doAction('clear')}
              className="h-auto min-h-8 max-w-full whitespace-normal text-left">
              {m.ui_offline_clear({}, locale)}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
