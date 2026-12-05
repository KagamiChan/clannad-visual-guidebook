import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import sirv from 'sirv'

export default defineConfig({
  plugins: [
    {
      name: 'legacy-guidebook-comparison',
      configureServer(server) {
        const directory = fileURLToPath(new URL('../guidebook', import.meta.url))
        server.middlewares.use(
          '/guidebook',
          sirv(directory, {
            dev: true,
            setHeaders(res, pathname) {
              if (pathname.endsWith('.html'))
                res.setHeader('Content-Type', 'text/html; charset=utf-8')
              if (pathname.endsWith('.js'))
                res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
            },
          }),
        )
      },
    },
  ],
})
