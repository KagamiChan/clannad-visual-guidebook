import { useEffect, useState, type ReactNode } from 'react'
import type { Decorator, Preview } from '@storybook/react-vite'
import { isLang, LANGS, LANG_LABEL, loadCore, loadUi, type Lang } from '../src/i18n'
import '../src/fonts/plex-sans.css'
import '../src/fonts/plex-sc.css'
import '../src/fonts/plex-jp.css'
import '../src/style.css'

function LocaleBoundary({ locale, children }: { locale: Lang; children: ReactNode }) {
  const [ready, setReady] = useState<Lang | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setError('')
    Promise.all([loadUi(locale), loadCore(locale)])
      .then(() => {
        if (live) setReady(locale)
      })
      .catch((cause: unknown) => {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      live = false
    }
  }, [locale])

  if (error) {
    return (
      <p role="alert" style={{ padding: 24, color: '#a02c35' }}>
        Could not load the {LANG_LABEL[locale]} catalogs: {error}
      </p>
    )
  }
  if (ready !== locale) {
    return (
      <p role="status" style={{ padding: 24, color: 'var(--ink-muted)' }}>
        Loading {LANG_LABEL[locale]} catalogs…
      </p>
    )
  }
  return (
    <div
      lang={locale}
      data-storybook-locale={locale}
      style={{
        minHeight: '100vh',
        padding: 24,
        background: 'var(--bg-page)',
        color: 'var(--ink-primary)',
      }}
    >
      {children}
    </div>
  )
}

const withLocale: Decorator = (Story, context) => {
  const requested = context.globals.locale
  const locale: Lang = typeof requested === 'string' && isLang(requested) ? requested : 'zh-CN'
  return (
    <LocaleBoundary locale={locale}>
      <Story />
    </LocaleBoundary>
  )
}

const preview: Preview = {
  decorators: [withLocale],
  initialGlobals: { locale: 'zh-CN' },
  globalTypes: {
    locale: {
      description: 'Guide UI and domain locale',
      toolbar: {
        title: 'Locale',
        icon: 'globe',
        dynamicTitle: true,
        items: LANGS.map((value) => ({ value, title: LANG_LABEL[value] })),
      },
    },
  },
  parameters: {
    controls: { expanded: true },
    options: {
      storySort: {
        order: ['Primitives', 'Foundations', 'Guide'],
      },
    },
  },
}

export default preview
