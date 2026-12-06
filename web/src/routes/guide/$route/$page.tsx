import { createFileRoute, notFound } from '@tanstack/react-router'
import { loadNodeIndex, loadSection, loadSteamPage } from '../../../data'
import { loadCore, loadUi } from '../../../i18n'
import { sectionExists } from '../../../manifest'
import { requestLanguage } from '../../../request-language'
import { Guide } from '../../../Guide'

type GuideSearch = { node?: string }
type NodeIndex = Record<string, { sectionId: string; text: string }>

export const Route = createFileRoute('/guide/$route/$page')({
  validateSearch: (search: Record<string, unknown>): GuideSearch => ({
    node: typeof search.node === 'string' && search.node ? search.node : undefined,
  }),
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: async ({ params, deps }) => {
    const sectionId = params.route + '/' + params.page
    if (!sectionExists(sectionId)) throw notFound()

    const lang = requestLanguage()
    const section = await loadSection(sectionId, lang)
    if (!section) throw notFound()

    let steamPage = null
    let nodeIndex: NodeIndex | null = null
    if (deps.node) {
      const node = section.nodes.find((candidate) => candidate.id === deps.node)
      if (node) {
        const [page, index] = await Promise.all([
          loadSteamPage(node.page, lang).catch((cause) => {
            console.error('steam page load failed', cause)
            return undefined
          }),
          loadNodeIndex(lang).catch((cause) => {
            console.error('node index load failed', cause)
            return undefined
          }),
        ])
        steamPage = page ?? null
        nodeIndex = index ? (Object.fromEntries(index) as NodeIndex) : null
      }
    }

    await Promise.all([loadCore(lang), loadUi(lang)])
    return { lang, section, node: deps.node, steamPage, nodeIndex }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData ? 'CLANNAD · ' + loaderData.section.title : 'CLANNAD 攻略手册',
      },
    ],
  }),
  component: GuidePage,
})

function GuidePage() {
  const { lang, section, node, steamPage, nodeIndex } = Route.useLoaderData()
  return (
    <Guide
      lang={lang}
      section={section}
      node={node}
      steamPage={steamPage}
      nodeIndex={nodeIndex}
    />
  )
}
