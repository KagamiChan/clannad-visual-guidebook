import { createFileRoute } from '@tanstack/react-router'
import {
  GuideLoadErrorPage,
  loadGuideRoute,
  renderGuidePage,
  validateGuideSearch,
} from '../-guide-page'

export const Route = createFileRoute('/$lang/guide/$route/')({
  validateSearch: validateGuideSearch,
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: ({ params, context, deps }) => loadGuideRoute(context.lang, params.route, undefined, deps.node),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData ? 'CLANNAD · ' + loaderData.section.title : 'CLANNAD',
      },
    ],
  }),
  errorComponent: GuideLoadErrorPage,
  component: GuideIndexPage,
})

function GuideIndexPage() {
  const loaderData = Route.useLoaderData()
  const { node } = Route.useSearch()
  return renderGuidePage(loaderData, node)
}
