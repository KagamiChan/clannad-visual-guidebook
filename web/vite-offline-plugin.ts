import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import manifest from '../data/manifest.json' with { type: 'json' }
import type { LangKey } from './src/language.ts'

const locales = { zh: 'zh-CN', en: 'en', ja: 'ja' } satisfies Record<LangKey, string>
const keys = Object.keys(locales) as LangKey[]
const chapterIds = manifest.routes.flatMap(route => route.sections.map(section => section.sectionId))
const publicAssets = [
  '/offline.html', '/manifest.webmanifest', '/favicon.svg', '/apple-touch-icon.png',
  '/icon-192.png', '/icon-512.png', '/icon-maskable-192.png', '/icon-maskable-512.png',
]
const workerSource = new URL('./service-worker.js', import.meta.url)
const publicRoot = new URL('./public/', import.meta.url)

function localeForModule(id: string) {
  return keys.find(key =>
    id.includes('/data/locales/' + key + '/') ||
    id.endsWith('/paraglide/messages/' + locales[key] + '.js') ||
    id.endsWith('virtual:guide-search-' + key + '.js') ||
    id.endsWith('.' + locales[key] + '.mdx'),
  )
}

function localeForFontStylesheet(fileName: string) {
  if (fileName.startsWith('assets/plex-sc-')) return 'zh'
  if (fileName.startsWith('assets/plex-jp-')) return 'ja'
}

export function guideOffline(): Plugin {
  return {
    name: 'guide-offline',
    apply: 'build',
    applyToEnvironment: environment => environment.name === 'client',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = Object.keys(bundle).filter(file => file.startsWith('assets/') && !file.endsWith('.map')).sort()
        const entries = files.filter(file => {
          const output = bundle[file]
          return output.type === 'chunk' && output.isEntry
        }).map(file => '/' + file)
        if (!entries.length) this.error('The guide offline build is missing the client entry')

        // CJK slices stay cacheable on demand. The download includes the
        // font CSS so cached glyphs remain usable alongside system fallback.
        const packFiles = files.filter(file => !/^assets\/IBMPlexSans(?:SC|JP)-.+\.woff2$/.test(file))
        const fileLocales = new Map(packFiles.map(file => {
          const output = bundle[file]
          const lang = output.type === 'chunk'
            ? localeForModule(output.facadeModuleId ?? '')
            : localeForFontStylesheet(file)
          return [file, lang]
        }))
        const guides = Object.fromEntries(keys.map(key => {
          const assets = new Set(packFiles.filter(file => !fileLocales.get(file) || fileLocales.get(file) === key))
          // Chunks may share code through static imports even when their entry
          // module belongs to a different locale. Include the static closure.
          for (const file of assets) {
            const output = bundle[file]
            if (output.type === 'chunk') {
              for (const dependency of output.imports) {
                if (fileLocales.has(dependency)) assets.add(dependency)
              }
            }
          }
          return [key, {
            pages: [...chapterIds, 'intro'].map(id => '/' + key + '/guide/' + id),
            markdown: chapterIds.map(id => '/' + key + '/guide-markdown/' + id),
            assets: [...publicAssets, ...[...assets].sort().map(file => '/' + file)],
          }]
        }))
        const payload = { entries, immutable: files.map(file => '/' + file), guides }
        const source = readFileSync(workerSource, 'utf8')
        const digest = createHash('sha256').update(JSON.stringify(payload)).update(source)
        for (const file of publicAssets) digest.update(readFileSync(new URL('.' + file, publicRoot)))
        const config = { version: digest.digest('hex').slice(0, 20), ...payload }
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: 'const config = ' + JSON.stringify(config) + ';\n' + source,
        })
      },
    },
  }
}
