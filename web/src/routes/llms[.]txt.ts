import { createFileRoute } from '@tanstack/react-router'
import { renderLlms } from '../public-discovery'

export const Route = createFileRoute('/llms.txt')({
  server: {
    handlers: {
      GET: async () => new Response(await renderLlms(), {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
    },
  },
})
