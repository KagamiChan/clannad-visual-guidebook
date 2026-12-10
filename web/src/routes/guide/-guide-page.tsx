import { notFound, redirect, useRouterState } from '@tanstack/react-router'
import { loadNodeIndex, loadSection, loadSteamMenus } from '../../data'
import { loadCore, loadUi, m, type Lang } from '../../i18n'
import { resolveGuideUrl, sectionLink } from '../../manifest'
import { requestLanguage } from '../../request-language'
import { Guide } from '../../Guide'

export type GuideSearch = { node?: string }
export type NodeIndex = Record<string, { sectionId: string; text: string }>

export class GuideDetailLoadError extends Error {
  readonly lang: Lang

  constructor(lang: Lang, cause: unknown) {
    super('Failed to load guide node detail', { cause })
    this.name = 'GuideDetailLoadError'
    this.lang = lang
  }
}

export function validateGuideSearch(search: Record<string, unknown>): GuideSearch {
  return {
    node: typeof search.node === 'string' && search.node ? search.node : undefined,
  }
}

export async function loadGuideRoute(
  routeId: string,
  page: string | undefined,
  nodeId: string,
) {
  const resolved = resolveGuideUrl(routeId, page)
  if (!resolved) throw notFound()
  if (resolved.redirect) {
    const target = sectionLink(resolved.sectionId)
    throw redirect({
      ...target,
      search: nodeId ? { node: nodeId } : {},
      replace: true,
    })
  }

  const sectionId = resolved.sectionId
  const lang = requestLanguage()
  await Promise.all([loadCore(lang), loadUi(lang)])

  const section = await loadSection(sectionId, lang)
  if (!section) throw notFound()

  let steamMenus = null
  let nodeIndex: NodeIndex | null = null
  if (nodeId) {
    const node = section.nodes.find((candidate) => candidate.id === nodeId)
    if (node) {
      try {
        const [steam, index] = await Promise.all([
          loadSteamMenus(node.id, lang),
          loadNodeIndex(lang),
        ])
        steamMenus = steam
        nodeIndex = index ? (Object.fromEntries(index) as NodeIndex) : null
      } catch (cause) {
        throw new GuideDetailLoadError(lang, cause)
      }
    }
  }

  return { lang, section, node: nodeId, steamMenus, nodeIndex }
}

export function GuideLoadErrorPage({ error }: { error: unknown }) {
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

export function renderGuidePage(
  loaderData: Awaited<ReturnType<typeof loadGuideRoute>>,
  searchNode: string | undefined,
) {
  const { lang, section, steamMenus, nodeIndex } = loaderData
  return (
    <Guide
      lang={lang}
      section={section}
      node={searchNode ?? ''}
      steamMenus={steamMenus}
      nodeIndex={nodeIndex}
    />
  )
}
