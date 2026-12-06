import { createFileRoute } from '@tanstack/react-router'
import {
  GuideLoadErrorPage,
  loadGuideRoute,
  renderGuidePage,
  validateGuideSearch,
} from '../-guide-page'

export const Route = createFileRoute('/guide/$route/$page')({
  validateSearch: validateGuideSearch,
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: ({ params, deps }) => loadGuideRoute(params.route, params.page, deps.node),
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

function GuidePage() {
  const loaderData = Route.useLoaderData()
  const { node } = Route.useSearch()
  return renderGuidePage(loaderData, node)
}
