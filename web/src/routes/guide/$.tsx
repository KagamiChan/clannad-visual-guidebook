import { createFileRoute } from '@tanstack/react-router'
import { resolveGuideUrl } from '../../manifest'
import { legacyLocaleRedirect } from '../../request-language'

export const Route = createFileRoute('/guide/$')({
  beforeLoad: ({ location, params }) => {
    const [route, ...pages] = params._splat?.split('/').filter(Boolean) ?? []
    const resolved = route && pages.length === 0 ? resolveGuideUrl(route) : null
    throw legacyLocaleRedirect(location, resolved?.redirect ? '/guide/' + resolved.sectionId : undefined)
  },
})
