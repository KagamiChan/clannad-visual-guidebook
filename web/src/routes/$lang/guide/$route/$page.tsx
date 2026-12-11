import { createFileRoute } from '@tanstack/react-router'
import { chapterHead } from '../../../../seo'
import {
  GuideLoadErrorPage,
  loadGuideRoute,
  renderGuidePage,
  validateGuideSearch,
} from '../-guide-page'

export const Route = createFileRoute('/$lang/guide/$route/$page')({
  validateSearch: validateGuideSearch,
  loaderDeps: ({ search }) => ({ node: search.node ?? '' }),
  loader: ({ params, context, deps }) => loadGuideRoute(context.lang, params.route, params.page, deps.node),
  head: chapterHead,
  errorComponent: GuideLoadErrorPage,
  component: GuidePage,
})

function GuidePage() {
  const loaderData = Route.useLoaderData()
  const { node } = Route.useSearch()
  return renderGuidePage(loaderData, node)
}
