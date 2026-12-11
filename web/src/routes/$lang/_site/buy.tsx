import { createFileRoute } from '@tanstack/react-router'
import { contentRoute } from '../../../content/page'
import { editorialHead } from '../../../seo'

export const Route = createFileRoute('/$lang/_site/buy')({
  ...contentRoute('buy'),
  head: editorialHead('buy'),
})
