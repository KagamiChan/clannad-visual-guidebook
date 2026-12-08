import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve the locally installed Vite CLI through the `web` package so the
// helper does not depend on pnpm being on PATH or on a shell.
const webDir = fileURLToPath(new URL('../web/', import.meta.url))
const requireFromWeb = createRequire(new URL('../web/package.json', import.meta.url))
const vitePackagePath = requireFromWeb.resolve('vite/package.json')
const viteBin = path.join(
  path.dirname(vitePackagePath),
  requireFromWeb(vitePackagePath).bin.vite,
)

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function waitFor(baseUrl: string): Promise<void> {
  let lastError: Error = new Error('Local Worker preview did not start')
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(baseUrl + '/guide/public/apr-14', { redirect: 'follow' })
      if (response.ok) return
      lastError = new Error('HTTP ' + response.status)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw lastError ?? new Error('Local Worker preview did not start')
}

function stop(child: import('node:child_process').ChildProcess | null | undefined): void {
  if (!child?.pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
}

/** Minimal handle returned by the local Workers-preview helper. */
export interface LocalWorker {
  baseUrl: string
  stop(): void
}

/**
 * Start the built app in the local Workers runtime via `vite preview` (the
 * Cloudflare Vite plugin runs it in workerd). These checks intentionally do
 * not run against the Vite dev server: SSR, cookies and the Worker entry are
 * part of what they verify.
 */
export async function startLocalWorker(): Promise<LocalWorker> {
  if (!fs.existsSync(path.join(webDir, 'dist/server/index.js'))) {
    throw new Error('Build the app first: pnpm build')
  }
  const port = await freePort()
  const baseUrl = 'http://127.0.0.1:' + port
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: webDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  child.stdout.on('data', () => {})
  child.stderr.on('data', (data) => process.stderr.write(data))
  try {
    await waitFor(baseUrl)
  } catch (error) {
    stop(child)
    throw error
  }
  return {
    baseUrl,
    stop: () => stop(child),
  }
}
