import { createFileRoute, notFound } from '@tanstack/react-router'
import { loadUi } from '../i18n'
import { languageFromPrefix } from '../language'

export const Route = createFileRoute('/$lang')({
  beforeLoad: async ({ params }) => {
    const lang = languageFromPrefix(params.lang)
    if (!lang) throw notFound()
    await loadUi(lang)
    return { lang }
  },
})
