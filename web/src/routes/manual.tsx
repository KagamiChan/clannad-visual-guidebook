import { createFileRoute } from '@tanstack/react-router'
import { loadManual } from '../data'
import { loadCore, loadUi, m } from '../i18n'
import { requestLanguage } from '../request-language'
import { Guide } from '../Guide'

type ManualSearch = { node?: string }

export const Route = createFileRoute('/manual')({
  validateSearch: (search: Record<string, unknown>): ManualSearch => ({
    node: typeof search.node === 'string' && search.node ? search.node : undefined,
  }),
  loader: async () => {
    const lang = requestLanguage()
    const [manual] = await Promise.all([loadManual(lang), loadCore(lang), loadUi(lang)])
    return { lang, manual }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? 'CLANNAD · ' + m.ui_manual_title({}, { locale: loaderData.lang })
          : 'CLANNAD 攻略手册',
      },
    ],
  }),
  component: ManualPage,
})

function ManualPage() {
  const { lang, manual } = Route.useLoaderData()
  const { node } = Route.useSearch()
  return <Guide lang={lang} manual={manual} node={node ?? ''} />
}
