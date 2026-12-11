import { createFileRoute, notFound } from '@tanstack/react-router'
import fontsJaUrl from '../fonts-ja.css?url'
import fontsZhUrl from '../fonts-zh.css?url'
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
    const lang = match.context.lang
    const href = lang === 'zh-CN' ? fontsZhUrl : lang === 'ja' ? fontsJaUrl : null
    return {
      links: href ? [{ rel: 'stylesheet', href }] : [],
    }
  },
})
