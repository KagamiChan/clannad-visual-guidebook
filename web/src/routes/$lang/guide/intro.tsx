import { createFileRoute } from '@tanstack/react-router'
import { Guide } from '../../../Guide'
import { loadCore } from '../../../i18n'
import { introHead } from '../../../seo'
import { GuideLoadErrorPage } from './-guide-page'

export const Route = createFileRoute('/$lang/guide/intro')({
  loader: async ({ context }) => { await loadCore(context.lang) },
  head: introHead,
  errorComponent: GuideLoadErrorPage,
  component: Introduction,
})

function Introduction() {
  const { lang } = Route.useRouteContext()
  return <Guide lang={lang} />
}
