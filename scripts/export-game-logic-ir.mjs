#!/usr/bin/env node
// Compile the CLANNAD Siglus story scripts (Build 6751983) into the compact,
// copyright-free Formal Game Logic IR committed at
// `data/provenance/game-logic-ir.json`.
//
//   CLANNAD_SS_DIR=<extracted dir> node scripts/export-game-logic-ir.mjs
//   node scripts/export-game-logic-ir.mjs --ss-dir <dir> [--pck <SceneZH.pck>] [--out <file>]
//   node scripts/export-game-logic-ir.mjs --check
//   node scripts/export-game-logic-ir.mjs --test
//
// The IR contains only coordinates, enums, register slots and numeric/boolean
// expression ASTs. Game dialogue, choice wording, Japanese register names and
// macro bodies never reach the output; `assertNoGameText` enforces that before
// anything is written. Dialogue survives only as text-free `narrative` spans
// with message serials; distinct terminal presentation survives as text-free
// `narrative` cues with source lines; static background changes survive as
// text-free `staging` observations with opaque asset-equivalence IDs.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import {
  buildSymbolTable,
  classifyEntries,
  parseInc,
  parseLocalDefines,
  stripBlockComments,
  stripLineComment,
} from './siglus/parse-inc.mjs'
import { parseSceneIr, OPAQUE_SCENES } from './siglus/parse-ss-ir.mjs'
import {
  collectOpaqueCodes,
  collectRegisters,
  countOperations,
  reduceScenes,
  registersByScope,
} from './siglus/reduce-ir.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..')
const DEFAULT_OUT = path.join(REPO_ROOT, 'data', 'provenance', 'game-logic-ir.json')

const OPAQUE_CODES = new Set([
  'bare-register-letter',
  'dynamic-jump',
  'dynamic-farcall',
  'dynamic-register-index',
  'engine-expression',
  'engine-state',
  'macro-recursion',
  'name-variant',
  'opaque-define',
  'presentation-register',
  'string-literal',
  'string-register',
  'unmapped-variable',
  'unparsed-tail',
])

const OP_CODES = new Set([
  'if',
  'switch',
  'menu',
  'assign',
  'jump',
  'farcall',
  'goto',
  'gosub',
  'return',
  'returnmenu',
  'break',
  'label',
  'narrative',
  'opaque',
  'staging',
  'while',
])

const EXPR_OPS = new Set([
  'reg',
  'lit',
  'neg',
  '!',
  '||',
  '&&',
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  '+',
  '-',
  '*',
  '/',
  '%',
  'opaque',
  'mes',
  'search',
  'external',
])

const SCHEMA_KEYS = new Set([
  'schemaVersion',
  'format',
  'provenance',
  'stats',
  'registers',
  'menus',
  'scenes',
  'appId',
  'buildId',
  'depotId',
  'scenePck',
  'includes',
  'tool',
  'formatVersion',
  'file',
  'sha256',
  'name',
  'version',
  'sceneFiles',
  'sourceLines',
  'sourceBytes',
  'incFiles',
  'rawMenus',
  'menuChoices',
  'dynamicSlots',
  'variableSerials',
  'guards',
  'assignments',
  'opCounts',
  'parser',
  'reduction',
  'unknown',
  'opaqueScenes',
  'liveRegisters',
  'logicMacroCalls',
  'inlineExpansions',
  'droppedUnresolvedLhs',
  'droppedStringRegister',
  'droppedPresentation',
  'dynamicJumps',
  'opaqueConditions',
  'arms',
  'else',
  'cases',
  'rawIfs',
  'survivingIfs',
  'rawAssigns',
  'survivingAssigns',
  'live',
  'liveCount',
  'definedCount',
  'scene',
  'line',
  'endLine',
  'kind',
  'var',
  'serials',
  'firstSerial',
  'lastSerial',
  'count',
  'cue',
  'asset',
  'dynamic',
  'choices',
  'index',
  'serial',
  'serialEvidence',
  'opaque',
  'body',
  'op',
  'arms',
  'cond',
  'elseBody',
  'expr',
  'reg',
  'scope',
  'slot',
  'value',
  'left',
  'right',
  'source',
  'needle',
  'code',
  'z',
  'label',
  'cases',
  'values',
  'F',
  'G',
  'Z',
  'A',
  'L',
  'S',
  'K',
])

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function splitArgs(args) {
  const out = []
  let value = ''
  let depth = 0
  let quote = ''
  for (const ch of args || '') {
    if (quote) {
      value += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      value += ch
      continue
    }
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      out.push(value.trim())
      value = ''
      continue
    }
    value += ch
  }
  if (value.trim() || out.length) out.push(value.trim())
  return out
}

function paramName(param) {
  const text = String(param || '').trim()
  const open = text.indexOf('(')
  if (open < 0) return { name: text, fallback: null }
  return { name: text.slice(0, open), fallback: text.slice(open + 1, text.lastIndexOf(')')) }
}

function substituteMacro(entry, argsText) {
  const args = argsText == null ? [] : splitArgs(argsText)
  const params = (entry.params || []).map(paramName)
  let body = entry.body
  for (let i = 0; i < params.length; i++) {
    const param = params[i]
    if (!param.name) continue
    const value = args[i] !== undefined ? args[i] : (param.fallback ?? '')
    body = body.replace(new RegExp(`${escapeRegExp(param.name)}(?![A-Za-z0-9_])`, 'g'), value)
  }
  return body
}

function createMacroResolver(parsedFiles, decisions) {
  const byName = new Map()
  for (const file of parsedFiles) {
    for (const entry of file.entries) {
      if (!byName.has(entry.name)) byName.set(entry.name, [])
      byName.get(entry.name).push(entry)
    }
  }
  const pick = (entries, argsText) => {
    const args = argsText == null ? [] : splitArgs(argsText)
    const parameterised = entries
      .filter((entry) => entry.kind === 'macro' || (entry.kind === 'define' && entry.params))
      .sort((a, b) => a.line - b.line)
    if (parameterised.length) {
      // Prefer the arity that matches the call site; fall back to the first.
      return (
        parameterised.find((entry) => (entry.params || []).length === args.length) || parameterised[0]
      )
    }
    const defines = entries.filter((entry) => entry.kind === 'define')
    const exact = defines.find((entry) => {
      if (!entry.fixedArgs) return args.length === 0
      return (
        entry.fixedArgs.length === args.length &&
        entry.fixedArgs.every((fixed, index) => fixed === args[index])
      )
    })
    if (exact) return exact
    return defines.find((entry) => !entry.fixedArgs) || null
  }
  return {
    expand(name, argsText) {
      const entries = byName.get(name)
      if (!entries || !entries.length) return null
      if (decisions.get(name) !== true) return null
      const entry = pick(entries, argsText)
      if (!entry) return null
      if (entry.params) return substituteMacro(entry, argsText)
      return entry.body
    },
  }
}

// Build a map from string-register (S[n]) to the `@mes_str` serial that
// initialises it. The seven Fuko SELBTN menus reference such variables; the
// serials live in seen9070.ss's SWITCH cases.
export function buildSerialByRegister(sceneFiles, symbols) {
  const map = new Map()
  const conflict = new Set()
  for (const file of sceneFiles) {
    const cleaned = stripBlockComments(String(file.source || '').replace(/^\uFEFF/, ''))
    for (const rawLine of cleaned.split(/\r?\n/)) {
      const line = stripLineComment(rawLine)
      const match = line.match(/(＠[^\s=+]+)\s*(?:\+=|=)\s*\(?\s*@mes_str\s*\(\s*(\d+)/)
      if (!match) continue
      const symbol = symbols.get(match[1])
      if (!symbol || symbol.kind !== 'register' || symbol.scope !== 'S') continue
      const key = `S[${symbol.slot}]`
      const serial = match[2].padStart(8, '0')
      if (map.has(key) && map.get(key) !== serial) conflict.add(key)
      else map.set(key, serial)
    }
  }
  for (const key of conflict) map.delete(key)
  return map
}

function sceneKeyOf(name) {
  const match = String(name).match(/seen(\d{4})\.ss$/i)
  return match ? match[1] : null
}

function sortScenes(files) {
  return [...files].sort((a, b) => {
    const ka = sceneKeyOf(a.name) || a.name
    const kb = sceneKeyOf(b.name) || b.name
    return ka.localeCompare(kb)
  })
}

function mergeParserStats(target, stats) {
  for (const [key, value] of Object.entries(stats)) {
    if (typeof value === 'number') target[key] = (target[key] || 0) + value
  }
}

function countDefinedSlots(parsedFiles) {  const seen = Object.fromEntries(['F', 'G', 'Z', 'A', 'L', 'S', 'K'].map((scope) => [scope, new Set()]))
  for (const file of parsedFiles) {
    for (const entry of file.entries) {
      if (entry.kind !== 'define') continue
      const match = String(entry.body || '')
        .split(/\r?\n/)[0]
        .match(/^([FGZALKS])\s*\[\s*0*(\d+)\s*\]$/)
      if (match && seen[match[1]]) seen[match[1]].add(Number(match[2]))
    }
  }
  return Object.fromEntries(
    Object.entries(seen)
      .filter(([, slots]) => slots.size > 0)
      .map(([scope, slots]) => [scope, slots.size]),
  )
}

function buildPresentationSlots(symbols) {
  const story = new Set()
  const candidates = new Set()
  for (const symbol of symbols.values()) {
    if (symbol.kind !== 'register') continue
    const key = `${symbol.scope}[${symbol.slot}]`
    if (symbol.presentation) candidates.add(key)
    else story.add(key)
  }
  for (const key of story) candidates.delete(key)
  return candidates
}

function countScenesAndOps(scenes) {  const counts = {}
  for (const scene of Object.values(scenes)) {
    if (scene.body) countOperations(scene.body, counts)
  }
  return counts
}

function collectLiveRegisters(scenes) {
  const keys = new Set()
  for (const scene of Object.values(scenes)) {
    if (scene.body) collectRegisters(scene.body, keys)
  }
  return registersByScope(keys)
}

function collectUnknownCodes(scenes) {
  const merged = {}
  for (const scene of Object.values(scenes)) {
    if (!scene.body) continue
    for (const [code, count] of Object.entries(collectOpaqueCodes(scene.body))) {
      merged[code] = (merged[code] || 0) + count
    }
  }
  return Object.fromEntries(Object.entries(merged).sort((a, b) => a[0].localeCompare(b[0])))
}

// Compile from in-memory sources. `sceneFiles` and `incFiles` are
// [{ name, source }]; `provenance` is already hashed by the caller.
export function compileGameLogicIr({ sceneFiles, incFiles, provenance, onUnknown }) {
  const parsedIncs = incFiles.map((file) => parseInc(file.source, file.name))
  const localDefines = sceneFiles.map((file) => parseLocalDefines(file.source, file.name))
  const symbols = buildSymbolTable(parsedIncs, { sceneLocal: localDefines })
  const decisions = classifyEntries([...parsedIncs, ...localDefines])
  const macros = createMacroResolver([...parsedIncs, ...localDefines], decisions)
  const serialByRegister = buildSerialByRegister(sceneFiles, symbols)
  const presentationSlots = buildPresentationSlots(symbols)

  const scenes = {}
  const menus = []
  const parserStats = {
    rawIfs: 0,
    rawMenus: 0,
    rawAssigns: 0,
    logicMacroCalls: 0,
    inlineExpansions: 0,
    droppedUnresolvedLhs: 0,
    droppedStringRegister: 0,
    droppedPresentation: 0,
    dynamicJumps: 0,
    opaqueConditions: 0,
  }
  const unknownNames = new Map()
  const parsedScenes = []

  for (const file of sortScenes(sceneFiles)) {
    const key = sceneKeyOf(file.name)
    if (!key) continue
    if (OPAQUE_SCENES.has(key)) {
      scenes[key] = { file: file.name, opaque: true }
      continue
    }
    const parsed = parseSceneIr(file.source, file.name, {
      symbols,
      macros,
      serialByRegister,
      presentationSlots,
    })
    parsedScenes.push({ key, file, parsed })
    for (const menu of parsed.menus) menus.push({ ...menu, scene: key })
    mergeParserStats(parserStats, parsed.stats)
    for (const [name, count] of parsed.unknownNames) {
      unknownNames.set(name, (unknownNames.get(name) || 0) + count)
    }
  }

  // Liveness and dead-write elimination span every scene: a flag written in one
  // scene is live because another scene's guard reads it.
  const reducedBodies = reduceScenes(
    Object.fromEntries(parsedScenes.map((item) => [item.key, item.parsed.body])),
  )
  for (const item of parsedScenes) {
    scenes[item.key] = { file: item.file.name, body: reducedBodies[item.key] }
  }

  menus.sort((a, b) => a.scene.localeCompare(b.scene) || a.line - b.line || a.endLine - b.endLine)

  if (onUnknown) onUnknown(unknownNames)

  const opCounts = countScenesAndOps(scenes)
  const live = collectLiveRegisters(scenes)
  const unknown = collectUnknownCodes(scenes)
  const sceneEntries = sortScenes(sceneFiles).filter((file) => sceneKeyOf(file.name))
  const sourceLines = sceneEntries.reduce((sum, file) => sum + String(file.source).split(/\r?\n/).length, 0)
  const sourceBytes = sceneEntries.reduce((sum, file) => sum + Buffer.byteLength(file.source), 0)
  const menuChoices = menus.reduce((sum, menu) => sum + menu.choices.length, 0)
  const dynamicSlots = menus.reduce((sum, menu) => sum + menu.dynamic, 0)
  const variableSerials = menus.reduce(
    (sum, menu) => sum + menu.choices.filter((choice) => choice.serialEvidence === 'variable').length,
    0,
  )
  const liveCount = Object.fromEntries(Object.entries(live).map(([scope, slots]) => [scope, slots.length]))

  return {
    schemaVersion: 1,
    format: 'clannad-game-logic-ir',
    provenance: {
      ...provenance,
      formatVersion: 1,
    },
    stats: {
      sceneFiles: sceneEntries.length,
      sourceLines,
      sourceBytes,
      incFiles: incFiles.length,
      rawMenus: parserStats.rawMenus,
      menus: menus.length,
      menuChoices,
      dynamicSlots,
      variableSerials,
      guards: opCounts.if || 0,
      assignments: opCounts.assign || 0,
      liveRegisters: liveCount,
      opaqueScenes: [...OPAQUE_SCENES].sort(),
      opCounts: Object.fromEntries(Object.entries(opCounts).sort((a, b) => a[0].localeCompare(b[0]))),
      parser: parserStats,
      reduction: {
        rawIfs: parserStats.rawIfs,
        survivingIfs: opCounts.if || 0,
        rawAssigns: parserStats.rawAssigns,
        survivingAssigns: opCounts.assign || 0,
      },
      unknown,
    },
    registers: {
      live,
      liveCount,
      definedCount: countDefinedSlots(parsedIncs),
    },
    menus: menus.map((menu) => ({
      scene: menu.scene,
      line: menu.line,
      endLine: menu.endLine,
      kind: menu.kind,
      var: menu.var,
      serials: menu.serials,
      dynamic: menu.dynamic,
      choices: menu.choices,
    })),
    scenes,
  }
}

// Recursively prove that the IR has no game text and only allowlisted fields.
export function assertNoGameText(value, trail = '$') {
  if (value == null) return
  if (typeof value === 'number' || typeof value === 'boolean') return
  if (typeof value === 'string') {
    if (/[^\x20-\x7E]/.test(value)) {
      throw new Error(`non-ASCII string at ${trail}`)
    }
    const allowed =
      OP_CODES.has(value) ||
      EXPR_OPS.has(value) ||
      OPAQUE_CODES.has(value) ||
      value === 'clannad-game-logic-ir' ||
      value === 'export-game-logic-ir' ||
      /^(?:F|G|Z|A|L|S|K)$/.test(value) ||
      /^seen\d{4}\.ss$/.test(value) ||
      /^\d{4,8}$/.test(value) ||
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ||
      /^[A-Za-z0-9_.-]+\.(?:pck|inc)$/.test(value) ||
      /^[0-9a-f]{64}$/.test(value) ||
      value === 'SELMSG' ||
      value === 'SELBTN' ||
      value === 'mes_sel' ||
      value === 'mes_str' ||
      value === 'variable' ||
      value === 'dynamic' ||
      value === 'literal' ||
      value === 'player-name'
    if (!allowed) throw new Error(`unexpected string "${value}" at ${trail}`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoGameText(item, `${trail}[${index}]`))
    return
  }
  for (const [key, item] of Object.entries(value)) {
    if (/^\d{4}$/.test(key)) {
      assertNoGameText(item, `${trail}.${key}`)
      continue
    }
    if (!SCHEMA_KEYS.has(key) && !OP_CODES.has(key) && !OPAQUE_CODES.has(key)) {
      throw new Error(`unexpected key "${key}" at ${trail}`)
    }
    assertNoGameText(item, `${trail}.${key}`)
  }
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function readSource(file) {
  return fs.readFileSync(file, 'utf8')
}

function findPck(ssDir) {
  const candidates = []
  if (process.env.CLANNAD_PCK) candidates.push(process.env.CLANNAD_PCK)
  let dir = path.resolve(ssDir)
  for (let i = 0; i < 6; i++) {
    candidates.push(path.join(dir, 'SceneZH.pck'))
    candidates.push(path.join(dir, 'input', 'SceneZH.pck'))
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || null
}

export function loadInputs(ssDir, pckPath) {
  const files = fs.readdirSync(ssDir)
  const sceneNames = files.filter((name) => /^seen\d{4}\.ss$/i.test(name)).sort()
  const incNames = files.filter((name) => /\.inc$/i.test(name)).sort()
  if (!sceneNames.length) throw new Error(`no seenXXXX.ss files in ${ssDir}`)
  const sceneFiles = sceneNames.map((name) => ({ name, source: readSource(path.join(ssDir, name)) }))
  const incFiles = incNames.map((name) => ({ name, source: readSource(path.join(ssDir, name)) }))
  const pck = pckPath ? path.resolve(pckPath) : findPck(ssDir)
  if (!pck) throw new Error('SceneZH.pck not found; pass --pck or set CLANNAD_PCK')
  const provenance = {
    appId: '324160',
    buildId: '6751983',
    depotId: '324163',
    scenePck: { file: path.basename(pck), sha256: sha256(fs.readFileSync(pck)) },
    includes: incFiles
      .map((file) => ({
        file: file.name,
        sha256: sha256(fs.readFileSync(path.join(ssDir, file.name))),
      }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    tool: { name: 'export-game-logic-ir', version: 1 },
  }
  return { sceneFiles, incFiles, provenance }
}

function summarize(ir, json) {
  const stats = ir.stats
  const live = ir.registers.liveCount
  const unknownEntries = Object.entries(stats.unknown)
  return [
    `build ${ir.provenance.buildId}: ${stats.sceneFiles} story scenes, ${stats.incFiles} includes`,
    `menus: ${stats.menus} occurrences, ${stats.menuChoices} slots (${stats.variableSerials} variable-backed serials, ${stats.dynamicSlots} unresolved)`,
    `logic: ${stats.guards} guards, ${stats.assignments} assignments, ${stats.opCounts.narrative || 0} narrative/cue nodes, ${stats.opCounts.staging || 0} staging observations, ${stats.rawMenus} raw menus`,
    `live registers: F=${live.F || 0} G=${live.G || 0} Z=${live.Z || 0} A=${live.A || 0} L=${live.L || 0} S=${live.S || 0}`,
    `opaque scenes: ${stats.opaqueScenes.join(', ') || 'none'}`,
    `unknown expression codes: ${unknownEntries.length ? unknownEntries.map(([code, count]) => `${code}=${count}`).join(', ') : 'none'}`,
    `size: ${Buffer.byteLength(json)} bytes (${zlib.gzipSync(Buffer.from(json)).length} gzipped)`,
  ]
}

function buildFromDisk(ssDir, pckPath, onUnknown) {
  const { sceneFiles, incFiles, provenance } = loadInputs(ssDir, pckPath)
  const ir = compileGameLogicIr({ sceneFiles, incFiles, provenance, onUnknown })
  assertNoGameText(ir)
  return ir
}

function writeOrCheck(ir, outFile, check) {
  const json = JSON.stringify(ir, null, 2) + '\n'
  if (check) {
    if (!fs.existsSync(outFile)) {
      console.error(`missing committed IR: ${outFile}`)
      return 1
    }
    const existing = fs.readFileSync(outFile, 'utf8')
    if (existing !== json) {
      console.error('committed IR differs from a fresh export')
      return 1
    }
    console.log(`check: ${outFile} matches a fresh export`)
    return 0
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, json)
  return 0
}

function usage() {
  return [
    'Usage:',
    '  node scripts/export-game-logic-ir.mjs [--ss-dir <dir>] [--pck <SceneZH.pck>] [--out <file>]',
    '  node scripts/export-game-logic-ir.mjs --check [--ss-dir <dir>]',
    '  node scripts/export-game-logic-ir.mjs --test',
    '',
    'Environment:',
    '  CLANNAD_SS_DIR  extracted Build 6751983 directory (.ss + .inc)',
    '  CLANNAD_PCK     path to SceneZH.pck (auto-detected when omitted)',
  ].join('\n')
}

function parseArgs(argv) {
  const options = { ssDir: process.env.CLANNAD_SS_DIR || null, pck: null, out: DEFAULT_OUT, check: false, test: false, verbose: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--test') options.test = true
    else if (arg === '--check') options.check = true
    else if (arg === '--verbose') options.verbose = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--ss-dir') options.ssDir = argv[++i]
    else if (arg.startsWith('--ss-dir=')) options.ssDir = arg.slice('--ss-dir='.length)
    else if (arg === '--pck') options.pck = argv[++i]
    else if (arg.startsWith('--pck=')) options.pck = arg.slice('--pck='.length)
    else if (arg === '--out') options.out = path.resolve(argv[++i])
    else if (arg.startsWith('--out=')) options.out = path.resolve(arg.slice('--out='.length))
    else options.error = `unknown argument: ${arg}`
  }
  return options
}

async function runTests() {
  const { runIrSuite } = await import('./siglus/ir-fixtures.mjs')
  const suite = runIrSuite({ compile: compileGameLogicIr, assertNoGameText })
  console.log('Formal Game Logic IR suite')
  for (const item of suite.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  console.log(`\n${suite.passed ? 'PASS' : 'FAIL'}: ${suite.cases.length} fixture cases`)
  return suite.passed ? 0 : 1
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.error || options.help) {
    if (options.error) console.error(options.error)
    console.log(usage())
    return options.error ? 2 : 0
  }
  if (options.test) return runTests()
  if (!options.ssDir) {
    console.error('missing --ss-dir (or CLANNAD_SS_DIR)')
    return 2
  }
  const ssDir = path.resolve(options.ssDir)
  if (!fs.existsSync(ssDir) || !fs.statSync(ssDir).isDirectory()) {
    console.error(`not a readable directory: ${ssDir}`)
    return 2
  }
  // Build twice in memory: a mismatch is a determinism bug, not a formatting nit.
  let unknownNames = new Map()
  const first = buildFromDisk(ssDir, options.pck, (names) => {
    unknownNames = names
  })
  const second = buildFromDisk(ssDir, options.pck)
  const firstJson = JSON.stringify(first, null, 2) + '\n'
  const secondJson = JSON.stringify(second, null, 2) + '\n'
  if (firstJson !== secondJson) {
    console.error('non-deterministic export: two builds differ')
    return 1
  }
  if (options.verbose && unknownNames.size) {
    const entries = [...unknownNames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)
    console.error('parser unknown names (not written to IR):')
    for (const [name, count] of entries) console.error(`  ${count}  ${name}`)
  }
  const unmapped = first.stats.unknown['unmapped-variable'] || 0
  if (unmapped > 0) {
    console.error(`unmapped ＠ variables survive in the reduced IR: ${unmapped}`)
    return 1
  }
  const status = writeOrCheck(first, options.out, options.check)
  if (status) return status
  if (!options.check) {
    console.log(summarize(first, firstJson).join('\n'))
    console.log(`written: ${options.out}`)
  }
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
