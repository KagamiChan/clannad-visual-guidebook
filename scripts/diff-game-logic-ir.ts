#!/usr/bin/env node
// Structural diff for two committed game-logic IR snapshots (schemaVersion 1).
//
//   node scripts/diff-game-logic-ir.ts <baseline.json> <candidate.json> [--json <outPath>]
//
// Exit codes:
//   0  structurally identical
//   1  differences found (menus, guards, backgrounds, narrative hashes, terminals)
//   2  invalid CLI arguments, unreadable input, or invalid IR
//
// The comparison is text-free and tuple-based. It lets a future bug report
// separate "the guide is wrong" from "the game edition changed".

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeIrScene, renderExpr } from './siglus/ir-model.ts'
import { validateIrAgainstSchema } from './siglus/schema-validate.ts'
import type {
  DiffCounts,
  DiffItem,
  DiffOutcome,
  DiffSection,
  DiffSectionName,
  DiffSummary,
  IrDiff,
  RawIrArm,
  RawIrBody,
  RawIrCase,
  RawIrDocument,
} from './siglus/types.ts'

function usage() {
  return [
    'Usage:',
    '  node scripts/diff-game-logic-ir.ts <baseline.json> <candidate.json> [--json <outPath>]',
    '',
    'Exit codes:',
    '  0  structurally identical',
    '  1  differences found',
    '  2  invalid arguments, unreadable input, or invalid IR',
  ].join('\n')
}

function readJson(file: string): RawIrDocument {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as RawIrDocument
}

function sha256(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function collect(ir: RawIrDocument): {
  scenes: Map<string, Record<string, unknown>>
  menus: Map<string, Record<string, unknown>>
  guards: Map<string, Record<string, unknown>>
  assignments: Map<string, Record<string, unknown>>
  gotos: Map<string, Record<string, unknown>>
  whiles: Map<string, Record<string, unknown>>
  terminals: Map<string, Record<string, unknown>>
  narratives: Map<string, Record<string, unknown>>
  backgrounds: Map<string, Record<string, unknown>>
} {
  const scenes = new Map<string, Record<string, unknown>>()
  const menus = new Map<string, Record<string, unknown>>()
  const guards = new Map<string, Record<string, unknown>>()
  const assignments = new Map<string, Record<string, unknown>>()
  const gotos = new Map<string, Record<string, unknown>>()
  const whiles = new Map<string, Record<string, unknown>>()
  const terminals = new Map<string, Record<string, unknown>>()
  const narratives = new Map<string, Record<string, unknown>>()
  const backgrounds = new Map<string, Record<string, unknown>>()

  for (const menu of ir.menus || []) {
    const scene = normalizeIrScene(menu.scene)
    menus.set(`${scene}:${menu.line}`, {
      scene,
      line: menu.line,
      kind: menu.kind,
      serials: menu.serials.map(String),
    })
  }

  for (const [rawKey, body] of Object.entries(ir.scenes || {})) {
    const scene = normalizeIrScene(rawKey)
    // Ordered tuple structure digest catches assignment RHS/goto/while changes
    // and statements moving between branches even when category counts match.
    const digest = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16)
    scenes.set(scene, { scene, statements: body.length, digest })

    const walk = (statements: RawIrBody, prefix: string): void => {
      statements.forEach((statement, index) => {
        const path = prefix ? `${prefix}.${index}` : String(index)
        const kind = statement[0]
        const line = statement[1]
        if (kind === 'if') {
          ;(statement[2] as RawIrArm[]).forEach((arm: RawIrArm, armIndex: number) => {
            guards.set(`${scene}:${path}:arm:${armIndex}`, {
              scene,
              line,
              arm: armIndex,
              condition: renderExpr(arm[1]),
            })
            walk(arm[2], `${path}.arm.${armIndex}`)
          })
          if (statement[3]) walk(statement[3], `${path}.else`)
        } else if (kind === 'switch') {
          guards.set(`${scene}:${path}:discriminant`, {
            scene,
            line,
            arm: 'discriminant',
            condition: renderExpr(statement[2]),
          })
          ;(statement[3] as RawIrCase[]).forEach((arm, armIndex: number) => {
            guards.set(`${scene}:${path}:case:${armIndex}`, {
              scene,
              line,
              arm: `case:${armIndex}`,
              condition: renderExpr(arm[0]),
            })
            walk(arm[1], `${path}.case.${armIndex}`)
          })
          if (statement[4]) walk(statement[4], `${path}.default`)
        } else if (kind === 'while') {
          whiles.set(`${scene}:${path}`, {
            scene,
            line,
            condition: renderExpr(statement[2]),
          })
          walk(statement[3], `${path}.body`)
        } else if (kind === 'assign') {
          assignments.set(`${scene}:${path}`, {
            scene,
            line,
            register: statement[2],
            operator: statement[3],
            value: renderExpr(statement[4]),
          })
        } else if (kind === 'goto' || kind === 'gosub') {
          gotos.set(`${scene}:${path}`, {
            scene,
            line,
            kind,
            target: statement[2],
          })
        } else if (kind === 'return' || kind === 'returnmenu' || kind === 'jump' || kind === 'farcall') {
          terminals.set(`${scene}:${path}`, {
            scene,
            line,
            kind,
            target: kind === 'jump' || kind === 'farcall' ? normalizeIrScene(statement[2]) : null,
            entryZ: kind === 'jump' || kind === 'farcall' ? statement[3] : null,
          })
        } else if (kind === 'bg') {
          backgrounds.set(`${scene}:${path}`, {
            scene,
            line,
            hash: statement[2],
          })
        } else if (kind === 'nar') {
          narratives.set(`${scene}:${path}`, {
            scene,
            startLine: statement[1],
            endLine: statement[2],
            firstSerial: statement[3],
            lastSerial: statement[4],
            count: statement[5],
            hash: statement[6],
          })
        }
      })
    }
    walk(body, '')
  }
  return { scenes, menus, guards, assignments, gotos, whiles, terminals, narratives, backgrounds }
}

function diffKind<T extends Record<string, unknown>>(
  a: Map<string, T>,
  b: Map<string, T>,
  describe: (value: T) => Record<string, unknown> = (value) => value,
): DiffSection {
  const added: DiffItem[] = []
  const removed: DiffItem[] = []
  const changed: DiffSection['changed'] = []
  for (const [key, value] of b) {
    if (!a.has(key)) added.push({ key, ...describe(value) })
    else if (JSON.stringify(a.get(key)) !== JSON.stringify(value)) {
      changed.push({ key, before: describe(a.get(key) as T), after: describe(value) })
    }
  }
  for (const [key, value] of a) {
    if (!b.has(key)) removed.push({ key, ...describe(value) })
  }
  return { added, removed, changed }
}

export function compareIr(baseline: RawIrDocument, candidate: RawIrDocument): IrDiff {
  const a = collect(baseline)
  const b = collect(candidate)
  return {
    scenes: diffKind(a.scenes, b.scenes, (value) => value),
    menus: diffKind(a.menus, b.menus, (value) => value),
    guards: diffKind(a.guards, b.guards, (value) => value),
    assignments: diffKind(a.assignments, b.assignments, (value) => value),
    gotos: diffKind(a.gotos, b.gotos, (value) => value),
    whiles: diffKind(a.whiles, b.whiles, (value) => value),
    terminals: diffKind(a.terminals, b.terminals, (value) => value),
    narratives: diffKind(a.narratives, b.narratives, (value) => value),
    backgrounds: diffKind(a.backgrounds, b.backgrounds, (value) => value),
  }
}

const SECTIONS = [
  'scenes',
  'menus',
  'guards',
  'assignments',
  'gotos',
  'whiles',
  'terminals',
  'narratives',
  'backgrounds',
] as const satisfies readonly DiffSectionName[]

export function summarize(diff: IrDiff): DiffSummary {
  let total = 0
  const summary = {} as DiffSummary
  for (const section of SECTIONS) {
    const counts: DiffCounts = {
      added: diff[section].added.length,
      removed: diff[section].removed.length,
      changed: diff[section].changed.length,
    }
    summary[section] = counts
    total += counts.added + counts.removed + counts.changed
  }
  summary.total = total
  return summary
}

export function diffIrFiles(baselinePath: string, candidatePath: string): DiffOutcome {
  const baseline = readJson(baselinePath)
  const candidate = readJson(candidatePath)
  for (const [label, ir] of [
    ['baseline', baseline],
    ['candidate', candidate],
  ]) {
    const schema = validateIrAgainstSchema(ir)
    if (!schema.valid) {
      return { error: `${label} IR does not match data/provenance/game-logic-ir.schema.json: ${schema.errors[0]}` }
    }
  }
  const diff = compareIr(baseline, candidate)
  const summary = summarize(diff)
  return {
    diff,
    summary,
    report: {
      schemaVersion: 1,
      tool: 'diff-game-logic-ir',
      inputs: {
        baseline: { file: path.resolve(baselinePath), sha256: sha256(baselinePath) },
        candidate: { file: path.resolve(candidatePath), sha256: sha256(candidatePath) },
      },
      provenance: {
        before: baseline.provenance || null,
        after: candidate.provenance || null,
      },
      summary,
      diff,
    },
  }
}

export function runCli(argv: string[]): number {
  const args: string[] = []
  const options: { json: string | null; help: boolean; error: string | null } = {
    json: null,
    help: false,
    error: null,
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--json') {
      const next = argv[index + 1]
      if (next == null || next === '' || next.startsWith('--')) options.error = '--json requires a value'
      else {
        options.json = next
        index++
      }
    } else if (arg.startsWith('--json=')) {
      const next = arg.slice('--json='.length)
      if (!next) options.error = '--json requires a value'
      else options.json = next
    } else if (arg.startsWith('--')) {
      options.error = `unknown argument: ${arg}`
    } else {
      args.push(arg)
    }
  }
  if (options.error || options.help) {
    if (options.error) console.error(options.error)
    console.log(usage())
    return options.error ? 2 : 0
  }
  if (args.length !== 2) {
    console.error('expected exactly two IR files')
    console.log(usage())
    return 2
  }
  let result
  try {
    result = diffIrFiles(args[0], args[1])
  } catch (error) {
    console.error(`cannot read IR: ${error instanceof Error ? error.message : String(error)}`)
    return 2
  }
  if ('error' in result) {
    console.error(result.error)
    return 2
  }
  const { summary, diff, report } = result
  console.log(`IR diff: ${summary.total} structural differences`)
  for (const section of SECTIONS) {
    const counts = summary[section]
    console.log(`  ${section}: +${counts.added} -${counts.removed} ~${counts.changed}`)
  }
  if (summary.total) {
    for (const section of SECTIONS) {
      for (const item of diff[section].changed.slice(0, 10)) console.log(`  ~ ${section} ${item.key}`)
      for (const item of diff[section].added.slice(0, 10)) console.log(`  + ${section} ${item.key}`)
      for (const item of diff[section].removed.slice(0, 10)) console.log(`  - ${section} ${item.key}`)
    }
  }
  if (options.json) {
    const target = path.resolve(options.json)
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`)
      console.log(`report: ${target}`)
    } catch (error) {
      console.error(`cannot write report: ${error instanceof Error ? error.message : String(error)}`)
      return 2
    }
  }
  return summary.total ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2))
}
