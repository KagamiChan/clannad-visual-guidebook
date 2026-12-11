import { createFileRoute } from '@tanstack/react-router'
import { legacyLocaleRedirect } from '../request-language'

export const Route = createFileRoute('/')({
  beforeLoad: ({ location }) => {
    throw legacyLocaleRedirect(location)
  },
})
