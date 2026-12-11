import { createFileRoute, redirect } from '@tanstack/react-router'
import { contentRoute } from '../../../content/page'
import { editorialHead } from '../../../seo'

export const Route = createFileRoute('/$lang/_site/')({
  ...contentRoute('home'),
  head: editorialHead('home'),
  beforeLoad: ({ location }) => {
    if (!location.pathname.endsWith('/')) {
      const href = location.href.replace(/^(\/[^/?#]+)(?=[?#]|$)/, '$1/')
      throw redirect({ href, replace: true })
    }
  },
})
