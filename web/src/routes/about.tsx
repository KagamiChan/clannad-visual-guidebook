import { createFileRoute } from '@tanstack/react-router'
import { loadManual } from '../data'
import { loadCore, loadUi, m } from '../i18n'
import { requestLanguage } from '../request-language'
import { Guide } from '../Guide'

export const Route = createFileRoute('/about')({
  loader: async () => {
    const lang = requestLanguage()
    const [about] = await Promise.all([loadManual(lang), loadCore(lang), loadUi(lang)])
    return { lang, about }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? 'CLANNAD · ' + m.ui_about_title({}, { locale: loaderData.lang })
          : 'CLANNAD 攻略手册',
      },
    ],
  }),
  component: AboutPage,
})

function AboutPage() {
  const { lang, about } = Route.useLoaderData()
  return <Guide lang={lang} about={about} node="" />
}
