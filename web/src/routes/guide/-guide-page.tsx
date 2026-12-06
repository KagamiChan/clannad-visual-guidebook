import { notFound, redirect, useRouterState } from '@tanstack/react-router'
import { loadNodeIndex, loadSection, loadSteamPage } from '../../data'
import { computeEventStages, findStageForNode } from '../../event-stages'
import { loadCore, loadUi, m, type Lang } from '../../i18n'
import { resolveGuideUrl, sectionLink, stageLink } from '../../manifest'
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
  stageParam?: string,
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

  const stages = computeEventStages(section)
  let resolvedStage: string | undefined = stageParam
  if (stages.length > 1) {
    if (!stageParam) {
      const matched = findStageForNode(stages, nodeId)
      const targetStage = matched ? matched.slug : '1'
      throw redirect({
        ...stageLink(sectionId, targetStage),
        search: nodeId ? { node: nodeId } : {},
        replace: true,
      })
    }
    if (stageParam !== 'all') {
      const active = stages.find((st) => st.slug === stageParam)
      if (!active) throw notFound()
      if (nodeId && !active.nodeIds.has(nodeId)) {
        const matched = findStageForNode(stages, nodeId)
        if (matched) {
          throw redirect({
            ...stageLink(sectionId, matched.slug),
            search: { node: nodeId },
            replace: true,
          })
        }
      }
    }
    resolvedStage = stageParam
  } else if (stageParam) {
    throw notFound()
  }

  let steamPage = null
  let nodeIndex: NodeIndex | null = null
  if (nodeId) {
    const node = section.nodes.find((candidate) => candidate.id === nodeId)
    if (node) {
      try {
        const [steam, index] = await Promise.all([
          loadSteamPage(node.page, lang),
          loadNodeIndex(lang),
        ])
        steamPage = steam ?? null
        nodeIndex = index ? (Object.fromEntries(index) as NodeIndex) : null
      } catch (cause) {
        throw new GuideDetailLoadError(lang, cause)
      }
    }
  }

  return { lang, section, node: nodeId, stage: resolvedStage, steamPage, nodeIndex }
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
  const { lang, section, stage, steamPage, nodeIndex } = loaderData
  return (
    <Guide
      lang={lang}
      section={section}
      stage={stage}
      node={searchNode ?? ''}
      steamPage={steamPage}
      nodeIndex={nodeIndex}
    />
  )
}
