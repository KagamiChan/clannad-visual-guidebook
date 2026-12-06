import { createFileRoute } from '@tanstack/react-router'
import {
  GuideLoadErrorPage,
  loadGuideRoute,
  renderGuidePage,
  validateGuideSearch,
} from '../-guide-page'

export const Route = createFileRoute('/guide/$route/$page_/$stage')({
  validateSearch: validateGuideSearch,
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: ({ params, deps }) =>
    loadGuideRoute(params.route, params.page, deps.node, params.stage),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData ? 'CLANNAD · ' + loaderData.section.title : 'CLANNAD 攻略手册',
      },
    ],
  }),
  errorComponent: GuideLoadErrorPage,
  component: GuideStagePage,
})

function GuideStagePage() {
  const loaderData = Route.useLoaderData()
  const { node } = Route.useSearch()
  return renderGuidePage(loaderData, node)
}
