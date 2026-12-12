#!/usr/bin/env node
// Browser-side chart regression checks against the built Workers app.
//
//   node scripts/check-chart.ts           # all sections x 3 locales x desktop/mobile
//   node scripts/check-chart.ts --quick   # representative sections only
//   node scripts/check-chart.ts http://127.0.0.1:4321  # use an existing preview
//
// For every run it reads the rendered DOM and verifies card/edge geometry,
// canonical source/menu order, text containment and minimap interaction
// (mouse click, touch tap, drag and keyboard panning). Exits non-zero with a
// bounded list of failures.
import { contractHiddenNodes } from '../web/src/layout.ts'
import { boundMenus, type MenuTable } from '../web/src/menu-table.ts'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import type { Browser } from 'playwright-chromium'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'

interface ChartCheckResult {
  error?: string
  engine?: string | null
  cardCount?: number
  edgeCount?: number
  layerCount?: number
  issues?: Array<{ kind: string; detail: string }>
}

const ROOT = process.cwd()
const quick = process.argv.includes('--quick')
const externalUrl = process.argv.find(
  (argument) => argument.startsWith('http://') || argument.startsWith('https://'),
)
const namedSections = [
  'public/apr-18',
  'public/apr-19',
  'public/apr-21',
  'public/apr-23',
  'public/apr-24',
  'fuuko',
  'tomoyo',
  'fujibayashi',
  'nagisa',
  'after-story',
]
function allSections(): string[] {
  const root = path.join(ROOT, 'data/sections')
  return fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.replaceAll('\\', '/').slice(0, -5))
    .sort()
}
const sections = quick ? namedSections : allSections()

const menuOrders: Array<{
  parentId: string
  choices: Array<{ nodeId: string; index: number }>
}> = []
const menuTable: MenuTable = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/menus.json'), 'utf8'))
for (const menu of boundMenus(menuTable)) {
  if (menu.role !== 'live-choice') continue
  const choices = (menu.choices ?? [])
    .filter((choice) => choice.nodeId && typeof choice.index === 'number')
    .map((choice) => ({ nodeId: choice.nodeId as string, index: choice.index as number }))
  if (choices.length >= 2) menuOrders.push({ parentId: menu.parentId, choices })
}

const langs = ['zh-CN', 'en', 'ja']
const viewports: Array<{ name: string; width: number; height: number; touch: boolean }> = [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'mobile', width: 390, height: 844, touch: true },
]
const problems: Array<{
  section: string
  lang: string
  viewport: string
  kind: string
  detail: string
}> = []
const fail = (
  section: string,
  lang: string,
  viewport: string,
  kind: string,
  detail: string,
): void => {
  problems.push({ section, lang, viewport, kind, detail })
}

let worker: LocalWorker | undefined
let browser: Browser | undefined
try {
  let baseUrl: string = externalUrl || ''
  if (!baseUrl) {
    worker = await startLocalWorker()
    baseUrl = worker.baseUrl
  }

  browser = await chromium.launch()
  const results: Array<{
    section: string
    lang: string
    viewport: string
    cards: number | undefined
    edges: number | undefined
    layers: number | undefined
    issues: number
    minimapMoved: boolean
    ms: number
  }> = []
  let dragChecked = false

  for (const viewport of viewports) {
    for (const lang of langs) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        hasTouch: viewport.touch,
        isMobile: viewport.touch,
        reducedMotion: 'reduce',
      })
      await context.addInitScript(() => {
        localStorage.removeItem('clannad:layout')
      })
      const page = await context.newPage()
      page.on('pageerror', (error: Error) => fail('*', lang, viewport.name, 'pageerror', String(error)))

      for (const section of sections) {
        const started = Date.now()
        await page.goto(baseUrl + '/' + (lang === 'zh-CN' ? 'zh' : lang) + '/guide/' + section, { waitUntil: 'load' })
        await page.waitForSelector('.chart-shell[data-engine="custom"] .node', { timeout: 20000 })
        await page.evaluate(() => document.fonts?.ready)
        await page.waitForTimeout(100)

        const sectionEdges = contractHiddenNodes(JSON.parse(
          fs.readFileSync(path.join(ROOT, 'data/sections', section + '.json'), 'utf8'),
        )).edges
        const check = (await page.evaluate(({ menuOrders, sectionEdges }) => {
          const canvas = document.querySelector('.canvas')
          if (!canvas) return { error: 'no canvas' }
          const cards = [...document.querySelectorAll<HTMLElement>('.node')].map((element) => ({
            id: element.getAttribute('data-node') || '',
            x: element.offsetLeft,
            y: element.offsetTop,
            w: element.offsetWidth,
            h: element.offsetHeight,
            events: element.querySelectorAll('.node-event').length,
            summary: !!element.querySelector('.event-count'),
            layer: Number(element.getAttribute('data-layer')),
            order: Number(element.getAttribute('data-order')),
            component: Number(element.getAttribute('data-component')),
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
          }))
          const edges = [...document.querySelectorAll('svg path[data-points]')].map((element) => ({
            id: element.getAttribute('data-edge') || '',
            from: element.getAttribute('data-from') || '',
            to: element.getAttribute('data-to') || '',
            kind: element.getAttribute('data-kind') || '',
            points: (element.getAttribute('data-points') || '')
              .split(';')
              .filter(Boolean)
              .map((pair) => {
                const [x, y] = pair.split(',').map(Number)
                return { x, y }
              }),
          }))

          const issues = []
          for (const card of cards) {
            if (card.events > 2 || (card.summary && (card.events !== 2 || card.h >= 260)))
              issues.push({ kind: 'dense-events', detail: card.id + ' height ' + card.h })
          }
          const byId = new Map(cards.map((card) => [card.id, card]))

          for (let i = 0; i < cards.length; i += 1) {
            for (let j = i + 1; j < cards.length; j += 1) {
              const a = cards[i]
              const b = cards[j]
              if (
                a.x < b.x + b.w - 0.5 &&
                a.x + a.w > b.x + 0.5 &&
                a.y < b.y + b.h - 0.5 &&
                a.y + a.h > b.y + 0.5
              )
                issues.push({ kind: 'card-overlap', detail: a.id + ' overlaps ' + b.id })
            }
          }

          for (const card of cards) {
            if (card.scrollHeight > card.clientHeight + 1)
              issues.push({
                kind: 'text-overflow-y',
                detail: card.id + ' ' + card.scrollHeight + ' > ' + card.clientHeight,
              })
            if (card.scrollWidth > card.clientWidth + 1)
              issues.push({
                kind: 'text-overflow-x',
                detail: card.id + ' ' + card.scrollWidth + ' > ' + card.clientWidth,
              })
          }

          const segments = []
          for (const edge of edges) {
            for (let index = 1; index < edge.points.length; index += 1) {
              const a = edge.points[index - 1]
              const b = edge.points[index]
              if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) {
                issues.push({ kind: 'diagonal', detail: edge.id })
                continue
              }
              const horizontal = Math.abs(a.y - b.y) < 0.01
              segments.push({
                edge: edge.id,
                from: edge.from,
                to: edge.to,
                orient: horizontal ? 'h' : 'v',
                fixed: horizontal ? a.y : a.x,
                lo: horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y),
                hi: horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y),
              })
              for (const card of cards) {
                if (card.id === edge.from || card.id === edge.to) continue
                const left = Math.min(a.x, b.x)
                const right = Math.max(a.x, b.x)
                const top = Math.min(a.y, b.y)
                const bottom = Math.max(a.y, b.y)
                const inset = 1.2
                if (
                  left < card.x + card.w - inset &&
                  right > card.x + inset &&
                  top < card.y + card.h - inset &&
                  bottom > card.y + inset
                )
                  issues.push({
                    kind: 'edge-through-card',
                    detail: edge.id + ' crosses ' + card.id,
                  })
              }
            }
            if (edge.kind === 'flow') {
              const first = edge.points[0]
              const last = edge.points[edge.points.length - 1]
              const from = byId.get(edge.from)
              const to = byId.get(edge.to)
              if (
                !from ||
                !to ||
                Math.abs(first.y - (from.y + from.h)) > 0.6 ||
                first.x < from.x + 1 ||
                first.x > from.x + from.w - 1 ||
                Math.abs(last.y - to.y) > 0.6 ||
                last.x < to.x + 1 ||
                last.x > to.x + to.w - 1
              )
                issues.push({ kind: 'endpoint', detail: edge.id })
            }
          }

          for (let i = 0; i < segments.length; i += 1) {
            for (let j = i + 1; j < segments.length; j += 1) {
              const a = segments[i]
              const b = segments[j]
              if (a.edge === b.edge || a.orient !== b.orient) continue
              if (Math.abs(a.fixed - b.fixed) > 0.6) continue
              const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo)
              if (overlap <= 1) continue
              if (a.orient === 'v' && (a.from === b.from || a.to === b.to)) continue
              issues.push({
                kind: 'false-merge',
                detail:
                  'edges ' + a.edge + ' and ' + b.edge + ' overlap on ' +
                  (a.orient === 'v' ? 'x' : 'y') + '=' + a.fixed.toFixed(1) +
                  ' for ' + overlap.toFixed(1) + 'px',
              })
            }
          }

          // Match the geometry invariant: only siblings sharing the exact same
          // parent set on the same layer must keep canonical order. The
          // parent-barycenter pass may reorder unrelated subtrees in a layer.
          const layerKeys = new Set<string>()
          const parentsByNode = new Map<string, string[]>()
          for (const edge of sectionEdges) {
            const list = parentsByNode.get(edge.to) ?? []
            if (!list.includes(edge.from)) list.push(edge.from)
            parentsByNode.set(edge.to, list)
          }
          const bySiblingGroup = new Map<string, typeof cards>()
          for (const card of cards) {
            layerKeys.add(card.component + ':' + card.layer)
            const pars = ([...(parentsByNode.get(card.id) ?? [])] as string[]).sort().join(',')
            if (!pars) continue
            const key = card.component + ':' + card.layer + ':' + pars
            const list = bySiblingGroup.get(key) ?? []
            list.push(card)
            bySiblingGroup.set(key, list)
          }
          for (const [key, list] of bySiblingGroup) {
            list.sort((a: (typeof cards)[number], b: (typeof cards)[number]) => a.x - b.x)
            for (let index = 1; index < list.length; index += 1) {
              if (list[index].order < list[index - 1].order)
                issues.push({
                  kind: 'order',
                  detail:
                    key + ' ' + list[index - 1].id + ' before ' + list[index].id +
                    ' in x order',
                })
            }
          }

          for (const menu of menuOrders) {
            if (!byId.has(menu.parentId)) continue
            const expected = [...menu.choices].sort((a, b) => a.index - b.index).map(choice => choice.nodeId)
            // The exit has no separate option card. Its link goes to the next date.
            if (menu.parentId === 'fuuko_0190') expected.push('fuuko_0220')
            const lists = document.querySelectorAll('#' + menu.parentId + ' > div > ol')
            if (![...lists].some(list => {
              const links = [...list.querySelectorAll<HTMLAnchorElement>(':scope > li > a:first-child')]
              return links.length === expected.length && links.every((link, i) => link.hash === '#' + expected[i])
            })) issues.push({ kind: 'reading-order', detail: menu.parentId })
            if (menu.choices.some((choice) => !byId.has(choice.nodeId))) continue
            const members = menu.choices.map((choice) => byId.get(choice.nodeId)!)
            const first = members[0]!
            if (
              members.some(
                (member) => member.component !== first.component || member.layer !== first.layer,
              )
            )
              continue
            const sorted = [...menu.choices].sort((a, b) => a.index - b.index)
            for (let index = 1; index < sorted.length; index += 1) {
              const previous = byId.get(sorted[index - 1]!.nodeId)!
              const current = byId.get(sorted[index]!.nodeId)!
              if (current.x <= previous.x - 0.5)
                issues.push({
                  kind: 'official-menu-order',
                  detail:
                    menu.parentId + ': ' + sorted[index - 1].nodeId +
                    ' (index ' + sorted[index - 1].index + ') is left of ' +
                    sorted[index].nodeId + ' (index ' + sorted[index].index + ')',
                })
            }
          }

          const engine = document.querySelector('.chart-shell')?.getAttribute('data-engine')
          return {
            engine,
            cardCount: cards.length,
            edgeCount: edges.length,
            layerCount: layerKeys.size,
            issues,
          }
        }, { menuOrders, sectionEdges })) as ChartCheckResult

        if (check.error) fail(section, lang, viewport.name, 'dom', check.error)
        for (const issue of check.issues || [])
          fail(section, lang, viewport.name, issue.kind, issue.detail)

        const minimap = page.locator('.minimap')
        if (viewport.width <= 640) {
          if (await minimap.isVisible()) fail(section, lang, viewport.name, 'minimap', 'mobile map starts open')
          await page.locator('.zoom button[aria-pressed=false]').click()
        }
        await minimap.waitFor({ timeout: 5000 })
        const minimapBox = await minimap.boundingBox()
        const viewportLocator = page.locator('.viewport')
        const scrollOf = (): Promise<{ left: number; top: number }> =>
          viewportLocator.evaluate((element) => ({
            left: element.scrollLeft,
            top: element.scrollTop,
          }))
        const scrollable = await viewportLocator.evaluate(
          (element) =>
            element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1,
        )
        let minimapMoved = false
        if (!minimapBox) {
          fail(section, lang, viewport.name, 'minimap', 'minimap has no box')
        } else if (scrollable) {
          const before = await scrollOf()
          const room = await viewportLocator.evaluate((element) => ({
            left: Math.max(0, element.scrollWidth - element.clientWidth),
            top: Math.max(0, element.scrollHeight - element.clientHeight),
          }))
          // Tap the quadrant opposite the current view: a fixed corner can map
          // back to the current clamped scroll position on short/wide boards.
          const fraction = (position: number, max: number): number =>
            max <= 1 ? 0.5 : position > max / 2 ? 0.18 : 0.82
          const x = minimapBox.x + minimapBox.width * fraction(before.left, room.left)
          const y = minimapBox.y + minimapBox.height * fraction(before.top, room.top)
          if (viewport.touch) await page.touchscreen.tap(x, y)
          else await page.mouse.click(x, y)
          await page.waitForTimeout(80)
          const afterClick = await scrollOf()
          minimapMoved =
            Math.abs(afterClick.left - before.left) > 1 ||
            Math.abs(afterClick.top - before.top) > 1
          if (!minimapMoved)
            fail(section, lang, viewport.name, 'minimap', 'click/tap did not move the viewport')

          await minimap.focus()
          await page.keyboard.press('Home')
          await page.waitForTimeout(50)
          const home = await scrollOf()
          if (home.left !== 0 || home.top !== 0)
            fail(section, lang, viewport.name, 'minimap', 'Home did not reset the viewport')
          await page.keyboard.press('ArrowDown')
          await page.waitForTimeout(50)
          const afterKey = await scrollOf()
          if (afterKey.top < home.top)
            fail(section, lang, viewport.name, 'minimap', 'ArrowDown did not pan down')

          if (!viewport.touch && !dragChecked) {
            dragChecked = true
            await page.keyboard.press('Home')
            const fromX = minimapBox.x + minimapBox.width * 0.25
            const fromY = minimapBox.y + minimapBox.height * 0.25
            const toX = minimapBox.x + minimapBox.width * 0.65
            const toY = minimapBox.y + minimapBox.height * 0.65
            const beforeDrag = await scrollOf()
            await page.mouse.move(fromX, fromY)
            await page.mouse.down()
            await page.mouse.move(toX, toY, { steps: 6 })
            await page.mouse.up()
            await page.waitForTimeout(80)
            const afterDrag = await scrollOf()
            if (
              Math.abs(afterDrag.left - beforeDrag.left) <= 1 &&
              Math.abs(afterDrag.top - beforeDrag.top) <= 1
            )
              fail(section, lang, viewport.name, 'minimap', 'drag did not move the viewport')
          }
        }

        results.push({
          section,
          lang,
          viewport: viewport.name,
          cards: check.cardCount,
          edges: check.edgeCount,
          layers: check.layerCount,
          issues: check.issues?.length || 0,
          minimapMoved,
          ms: Date.now() - started,
        })
      }
      await context.close()
    }
  }

  const summary = {
    sections: sections.length,
    runs: results.length,
    problems: problems.length,
    byKind: problems.reduce<Record<string, number>>((map, problem) => {
      map[problem.kind] = (map[problem.kind] || 0) + 1
      return map
    }, {}),
    firstProblems: problems.slice(0, 30),
    totalSeconds: Number((results.reduce((sum, entry) => sum + entry.ms, 0) / 1000).toFixed(1)),
  }
  console.log(JSON.stringify(summary, null, 2))
  if (problems.length) process.exitCode = 1
} finally {
  await browser?.close()
  worker?.stop()
}
