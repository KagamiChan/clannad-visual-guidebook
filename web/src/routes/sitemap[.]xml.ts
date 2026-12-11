import { createFileRoute } from '@tanstack/react-router'
import { renderSitemap } from '../public-discovery'

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () => new Response(renderSitemap(), {
        headers: { 'Content-Type': 'application/xml; charset=utf-8' },
      }),
    },
  },
})
