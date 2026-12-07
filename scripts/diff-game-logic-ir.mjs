#!/usr/bin/env node
// Structural diff for two committed game-logic IR snapshots.
//
//   node scripts/diff-game-logic-ir.mjs <baseline.json> <candidate.json> [--json <file>] [--fail-on-diff]
//
// The comparison is text-free and coordinate-based: scenes, menus (kind, serial
// list, choice count), guards (line, arm order, canonical numeric condition) and
// terminal control flow (return / returnmenu / jump / farcall). It is intended
// to separate "the guide is wrong" from "the game build/edition changed".

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeIrScene, renderExpr } from './siglus/ir-model.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

function usage() {
  return [
    'Usage:',
    '  node scripts/diff-game-logic-ir.mjs <baseline.json> <candidate.json> [--json <file>] [--fail-on-diff]',
    '',
    'Exit codes:',
    '  0  snapshots compared (differences reported)',
    '  1  --fail-on-diff and differences were found, or unreadable input',
    '  2  invalid arguments',
  ].join('\n')
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function guardKey(scene, line, index) {
  return `${scene}:${line}:arm:${index}`
}

function terminalKey(scene, line, kind) {
  return `${scene}:${line}:${kind}`
}

export function collect(ir) {
  const menus = new Map()
  const guards = new Map()
  const terminals = new Map()
  const narratives = new Map()
  const backgrounds = new Map()
  const staging = new Map()
  const scenes = new Map()
  for (const menu of ir.menus || []) {
    const scene = normalizeIrScene(menu.scene)
    menus.set(`${scene}:${menu.line}`, {
      scene,
      line: menu.line,
      kind: menu.kind,
      dynamic: menu.dynamic,
      serials: (menu.choices || []).map((choice) => choice.serial).sort(),
      choices: (menu.choices || []).length,
    })
  }
  for (const [key, scene] of Object.entries(ir.scenes || {})) {
    const sceneKey = normalizeIrScene(key)
    if (scene.opaque) {
      scenes.set(sceneKey, { opaque: true })
      continue
    }
    let count = 0
    const walk = (body) => {
      for (const op of body || []) {
        count++
        if (op.op === 'if') {
          ;(op.arms || []).forEach((arm, index) => {
            guards.set(guardKey(sceneKey, op.line, index), {
              scene: sceneKey,
              line: op.line,
              arm: index,
              condition: renderExpr(arm.cond),
            })
            walk(arm.body)
          })
          if (op.elseBody) walk(op.elseBody)
        } else if (op.op === 'switch') {
          ;(op.cases || []).forEach((arm, index) => {
            guards.set(guardKey(sceneKey, op.line, index), {
              scene: sceneKey,
              line: op.line,
              arm: index,
              condition: `case ${(arm.values || []).map((value) => renderExpr(value)).join('|')}`,
            })
            walk(arm.body)
          })
        } else if (['return', 'returnmenu', 'jump', 'farcall'].includes(op.op)) {
          terminals.set(terminalKey(sceneKey, op.line, op.op), {
            scene: sceneKey,
            line: op.line,
            kind: op.op,
            target: op.scene ? normalizeIrScene(op.scene) : null,
            label: op.label || (op.z != null ? `Z${String(op.z).padStart(2, '0')}` : null),
          })
        } else if (op.op === 'narrative') {
          narratives.set(`${sceneKey}:${op.line}`, {
            scene: sceneKey,
            line: op.line,
            endLine: op.endLine ?? op.line,
            serials: (op.serials || (op.serial != null ? [op.serial] : [])).map(String).sort(),
            firstSerial: op.firstSerial ?? null,
            lastSerial: op.lastSerial ?? null,
            count: op.count ?? null,
          })
        } else if (op.op === 'background' || op.op === 'bg') {
          backgrounds.set(`${sceneKey}:${op.line}`, {
            scene: sceneKey,
            line: op.line,
            endLine: op.endLine ?? op.line,
            serials: (op.serials || (op.serial != null ? [op.serial] : [])).map(String).sort(),
            id: op.id ?? null,
            code: op.code ?? null,
          })
        } else if (op.op === 'staging') {
          const key = op.asset ? `asset:${op.asset}` : `${sceneKey}:${op.line}`
          const previous = staging.get(key)
          staging.set(key, {
            kind: op.kind || 'staging',
            asset: op.asset ?? null,
            scene: op.asset ? null : sceneKey,
            line: op.asset ? null : op.line,
            occurrences: (previous?.occurrences || 0) + 1,
          })
        } else if (op.op === 'while') {
          walk(op.body)
        }
      }
    }
    walk(scene.body)
    scenes.set(sceneKey, { opaque: false, ops: count })
  }
  return { scenes, menus, guards, terminals, narratives, backgrounds, staging }
}

function diffKind(a, b, keyFn, describe) {
  const added = []
  const removed = []
  const changed = []
  for (const [key, value] of b) {
    if (!a.has(key)) added.push({ key, ...describe(value) })
    else if (JSON.stringify(a.get(key)) !== JSON.stringify(value)) {
      changed.push({ key, before: describe(a.get(key)), after: describe(value) })
    }
  }
  for (const [key, value] of a) {
    if (!b.has(key)) removed.push({ key, ...describe(value) })
  }
  return { added, removed, changed }
}

export function compareIr(baseline, candidate) {
  const a = collect(baseline)
  const b = collect(candidate)
  return {
    provenance: {
      before: baseline.provenance || null,
      after: candidate.provenance || null,
      sameBuild:
        baseline.provenance?.buildId === candidate.provenance?.buildId &&
        baseline.provenance?.depotId === candidate.provenance?.depotId,
    },
    scenes: diffKind(a.scenes, b.scenes, (value) => value.scene, (value) => value),
    menus: diffKind(a.menus, b.menus, (value) => `${value.scene}:${value.line}`, (value) => value),
    guards: diffKind(a.guards, b.guards, (value) => `${value.scene}:${value.line}:arm:${value.arm}`, (value) => value),
    terminals: diffKind(a.terminals, b.terminals, (value) => `${value.scene}:${value.line}:${value.kind}`, (value) => value),
    narratives: diffKind(a.narratives, b.narratives, (value) => `${value.scene}:${value.line}`, (value) => value),
    backgrounds: diffKind(a.backgrounds, b.backgrounds, (value) => `${value.scene}:${value.line}`, (value) => value),
    staging: diffKind(a.staging, b.staging, (value) => (value.asset ? `asset:${value.asset}` : `${value.scene}:${value.line}`), (value) => value),
  }
}

export function summarize(diff) {
  const sections = ['scenes', 'menus', 'guards', 'terminals', 'narratives', 'backgrounds', 'staging']
  let total = 0
  const summary = {}
  for (const section of sections) {
    const counts = {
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

function validateOutput(jsonPath) {
  const target = path.resolve(jsonPath)
  const tmpRoot = path.resolve(ROOT, 'tmp')
  const relative = path.relative(tmpRoot, target)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return { error: '--json must write inside the repository tmp/ directory' }
  }
  return { target }
}

function main(argv) {
  const args = []
  const options = { json: null, failOnDiff: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      console.log(usage())
      return 0
    }
    if (arg === '--fail-on-diff') options.failOnDiff = true
    else if (arg === '--json') options.json = argv[++i]
    else if (arg.startsWith('--json=')) options.json = arg.slice('--json='.length)
    else if (arg.startsWith('--')) {
      console.error(`unknown argument: ${arg}`)
      console.log(usage())
      return 2
    } else args.push(arg)
  }
  if (args.length !== 2) {
    console.error('expected exactly two IR files')
    console.log(usage())
    return 2
  }
  let output = null
  if (options.json) {
    const validation = validateOutput(options.json)
    if (validation.error) {
      console.error(validation.error)
      return 2
    }
    output = validation.target
  }
  let baseline
  let candidate
  try {
    baseline = readJson(args[0])
    candidate = readJson(args[1])
  } catch (error) {
    console.error(`cannot read IR: ${error.message}`)
    return 1
  }
  for (const [label, ir] of [
    ['baseline', baseline],
    ['candidate', candidate],
  ]) {
    if (ir.format !== 'clannad-game-logic-ir') {
      console.error(`${label} is not a clannad-game-logic-ir snapshot`)
      return 1
    }
  }
  const diff = compareIr(baseline, candidate)
  const summary = summarize(diff)
  const report = {
    schemaVersion: 1,
    tool: 'diff-game-logic-ir',
    inputs: {
      baseline: { file: path.resolve(args[0]), sha256: sha256(args[0]) },
      candidate: { file: path.resolve(args[1]), sha256: sha256(args[1]) },
    },
    summary,
    diff,
  }
  console.log(`IR diff: ${summary.total} structural differences`)
  for (const section of ['scenes', 'menus', 'guards', 'terminals', 'narratives', 'backgrounds', 'staging']) {
    const counts = summary[section]
    console.log(
      `  ${section}: +${counts.added} -${counts.removed} ~${counts.changed}`,
    )
  }
  if (summary.total) {
    for (const section of ['scenes', 'menus', 'guards', 'terminals', 'narratives', 'backgrounds', 'staging']) {
      for (const item of diff[section].changed.slice(0, 10)) {
        console.log(`  ~ ${section} ${item.key}`)
      }
      for (const item of diff[section].added.slice(0, 10)) {
        console.log(`  + ${section} ${item.key}`)
      }
      for (const item of diff[section].removed.slice(0, 10)) {
        console.log(`  - ${section} ${item.key}`)
      }
    }
  }
  if (output) {
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
    console.log(`report: ${output}`)
  }
  return options.failOnDiff && summary.total ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2))
}
