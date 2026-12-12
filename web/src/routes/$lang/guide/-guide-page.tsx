import { getRouteApi, notFound, redirect, useNavigate } from '@tanstack/react-router'
import { loadNodeIndex, loadSteamMenus } from '../../../data'
import { loadChapter } from '../../../chapter-content'
import { useEffect } from 'react'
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
      resetScroll: false,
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
    } else {
      const owner = (await loadNodeIndex(lang)).get(nodeId)
      if (!owner || owner.sectionId !== section.sectionId) {
        throw redirect({
          ...sectionLink(owner?.sectionId ?? section.sectionId, lang),
          search: owner ? { node: nodeId } : {},
          resetScroll: false,
          replace: true,
        })
      }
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
  return <GuidePage data={loaderData} node={searchNode} />
}

function GuidePage({ data, node }: { data: Awaited<ReturnType<typeof loadGuideRoute>>; node?: string }) {
  const navigate = useNavigate()
  const { lang, section, content, steamMenus, nodeIndex } = data
  useEffect(() => {
    const upgrade = () => {
      const id = location.hash.slice(1)
      // An explicit query wins over a conflicting fragment. Leave skip links alone.
      if (id && id !== 'main') {
        // Following a fragment can natively expand <details> before hydration.
        const reading = document.getElementById(id)?.closest('details')
        if (reading) reading.open = false
        void navigate({
          ...sectionLink(section.sectionId, lang),
          search: { node: node || id },
          hash: '',
          replace: true,
          resetScroll: false,
        })
      }
    }
    upgrade()
    window.addEventListener('hashchange', upgrade)
    return () => window.removeEventListener('hashchange', upgrade)
  }, [section, lang, navigate, node])
  return (
    <Guide lang={lang} section={section} chapter={content} node={node ?? ''}
      steamMenus={steamMenus} nodeIndex={nodeIndex} />
  )
}
