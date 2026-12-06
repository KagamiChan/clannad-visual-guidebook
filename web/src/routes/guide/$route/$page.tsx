import { createFileRoute, notFound, useRouterState } from '@tanstack/react-router'
import { loadNodeIndex, loadSection, loadSteamPage } from '../../../data'
import { loadCore, loadUi, m, type Lang } from '../../../i18n'
import { sectionExists } from '../../../manifest'
import { requestLanguage } from '../../../request-language'
import { Guide } from '../../../Guide'

type GuideSearch = { node?: string }
type NodeIndex = Record<string, { sectionId: string; text: string }>

class GuideDetailLoadError extends Error {
  readonly lang: Lang

  constructor(lang: Lang, cause: unknown) {
    super('Failed to load guide node detail', { cause })
    this.name = 'GuideDetailLoadError'
    this.lang = lang
  }
}

export const Route = createFileRoute('/guide/$route/$page')({
  validateSearch: (search: Record<string, unknown>): GuideSearch => ({
    node: typeof search.node === 'string' && search.node ? search.node : undefined,
  }),
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: async ({ params, deps }) => {
    const sectionId = params.route + '/' + params.page
    if (!sectionExists(sectionId)) throw notFound()

    const lang = requestLanguage()
    await Promise.all([loadCore(lang), loadUi(lang)])

    const section = await loadSection(sectionId, lang)
    if (!section) throw notFound()

    let steamPage = null
    let nodeIndex: NodeIndex | null = null
    if (deps.node) {
      const node = section.nodes.find((candidate) => candidate.id === deps.node)
      if (node) {
        try {
          const [page, index] = await Promise.all([
            loadSteamPage(node.page, lang),
            loadNodeIndex(lang),
          ])
          // A missing menu page is genuinely optional for this screen. A
          // rejected dynamic import is a load failure and must not be hidden.
          steamPage = page ?? null
          nodeIndex = index ? (Object.fromEntries(index) as NodeIndex) : null
        } catch (cause) {
          throw new GuideDetailLoadError(lang, cause)
        }
      }
    }

    return { lang, section, node: deps.node, steamPage, nodeIndex }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData ? 'CLANNAD · ' + loaderData.section.title : 'CLANNAD 攻略手册',
      },
    ],
  }),
  errorComponent: GuideLoadErrorPage,
  component: GuidePage,
})

function GuideLoadErrorPage({ error }: { error: unknown }) {
  const rootLang = useRouterState({
    select: (state) =>
      (state.matches[0]?.loaderData as { lang?: Lang } | undefined)?.lang,
  })
  const lang = error instanceof GuideDetailLoadError ? error.lang : (rootLang ?? 'zh-CN')
  return (
    <main className="book">
      <div className="load-error" role="alert">
        <span>{m.ui_load_failed({}, { locale: lang })}</span>
        <button type="button" onClick={() => location.reload()}>
          {m.ui_reload_page({}, { locale: lang })}
        </button>
      </div>
    </main>
  )
}

function GuidePage() {
  const { lang, section, steamPage, nodeIndex } = Route.useLoaderData()
  const { node: searchNode } = Route.useSearch()
  return (
    <Guide
      lang={lang}
      section={section}
      node={searchNode ?? ''}
      steamPage={steamPage}
      nodeIndex={nodeIndex}
    />
  )
}
