import { createFileRoute, notFound } from '@tanstack/react-router'
import { localeFontStylesheet } from '../fonts'
import { loadUi } from '../i18n'
import { languageFromPrefix } from '../language'

export const Route = createFileRoute('/$lang')({
  beforeLoad: async ({ params }) => {
    const lang = languageFromPrefix(params.lang)
    if (!lang) throw notFound()
    await loadUi(lang)
    return { lang }
  },
  head: ({ match }) => {
    const href = localeFontStylesheet(match.context.lang)
    return href ? { links: [{ rel: 'stylesheet', href }] } : {}
  },
})
