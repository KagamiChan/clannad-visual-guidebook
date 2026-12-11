import { getRouteApi, notFound, redirect } from '@tanstack/react-router'
import { loadNodeIndex, loadSteamMenus } from '../../../data'
import { loadChapter } from '../../../chapter-content'
import { ChapterReading } from '../../../chapter-reading'
import { m, type Lang } from '../../../i18n'
import { resolveGuideUrl, sectionLink } from '../../../manifest'
import { Guide } from '../../../Guide'

export type GuideSearch = { node?: string }
export type NodeIndex = Record<string, { sectionId: string; text: string }>

export function validateGuideSearch(search: Record<string, unknown>): GuideSearch {
  return {
    node: typeof search.node === 'string' && search.node ? search.node : undefined,
  }
}

export async function loadGuideRoute(
  lang: Lang,
  routeId: string,
  page: string | undefined,
  nodeId: string,
) {
  const resolved = resolveGuideUrl(routeId, page)
  if (!resolved) throw notFound()
  if (resolved.redirect) {
    const target = sectionLink(resolved.sectionId, lang)
    throw redirect({
      ...target,
      search: nodeId ? { node: nodeId } : {},
      replace: true,
    })
  }

  const chapter = await loadChapter(resolved.sectionId, lang)
  if (!chapter) throw notFound()
  const { section, content } = chapter

  let steamMenus = null
  let nodeIndex: NodeIndex | null = null
  if (nodeId) {
    const node = section.nodes.find((candidate) => candidate.id === nodeId)
    if (node) {
      const [steam, index] = await Promise.all([
        loadSteamMenus(node.id, lang),
        loadNodeIndex(lang),
      ])
      steamMenus = steam
      nodeIndex = Object.fromEntries(index)
    }
  }

  return { lang, section, content, steamMenus, nodeIndex }
}

export function GuideLoadErrorPage() {
  const { lang } = getRouteApi('/$lang').useRouteContext()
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
  const { lang, section, content, steamMenus, nodeIndex } = loaderData
  return (
    <>
      <Guide
        lang={lang}
        section={section}
        node={searchNode ?? ''}
        steamMenus={steamMenus}
        nodeIndex={nodeIndex}
      />
      <ChapterReading chapter={content} />
    </>
  )
}
