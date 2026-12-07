#!/usr/bin/env node
// Compile the CLANNAD Siglus story scripts (Build 6751983) into the compact,
// copyright-free Formal Game Logic IR committed at
// `data/provenance/game-logic-ir.json`.
//
//   CLANNAD_SS_DIR=<extracted dir> node scripts/export-game-logic-ir.ts
//   node scripts/export-game-logic-ir.ts --ss-dir <dir> [--pck <SceneZH.pck>] [--out <file>]
//   node scripts/export-game-logic-ir.ts --check
//   node scripts/export-game-logic-ir.ts --test
//
// The IR contains only coordinates, enums, register slots and numeric/boolean
// expression tuples. Game dialogue, choice wording, Japanese register names and
// macro bodies never reach the output; `assertNoGameText` enforces that before
// anything is written. Dialogue survives only as text-free `nar` spans with
// message serials; distinct terminal presentation survives as text-free opaque
// cues; static background changes survive as `bg` observations with opaque
// asset-equivalence IDs.
//
// The outer top-level keys are pretty-printed. Every scene is serialized as one
// compact JSON line, so Git diffs stay per-scene. `checkIrDomain` enforces the
// cross-record/layout properties (menu index, no adjacent nar, no schema
// pointer, one scene per line) while the standalone JSON Schema covers shape.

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
} from './siglus/parse-inc.ts'
import { parseSceneIr, OPAQUE_SCENES } from './siglus/parse-ss-ir.ts'
import { reduceScenes, registersByScope, walkExpressions } from './siglus/reduce-ir.ts'
import type {
  BinaryOperator,
  CompileInput,
  ExprAst,
  IncEntry,
  IrMenuRecord,
  IrProvenance,
  LogicBody,
  LogicNode,
  LogicSwitchNode,
  MacroResolver,
  MenuKind,
  ParsedIncFile,
  ParserStats,
  RawIrBody,
  RawIrDocument,
  RawIrExpr,
  RawIrStatement,
  Register,
  SourceFile,
  SymbolTable,
} from './siglus/types.ts'

interface ExportStats {
  sceneFiles: number
  sourceLines: number
  sourceBytes: number
  incFiles: number
  rawMenus: number
  menus: number
  menuChoices: number
  dynamicSlots: number
  variableSerials: number
  guards: number
  assignments: number
  liveRegisters: Record<string, number>
  opaqueScenes: string[]
  opCounts: Record<string, number>
  parser: ParserStats
  reduction: Record<string, number>
  unknown: Record<string, number>
}

interface ExportCliOptions {
  ssDir: string | null
  pck: string | null
  out: string
  check: boolean
  test: boolean
  verbose: boolean
  help: boolean
  error?: string
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..')
const DEFAULT_OUT = path.join(REPO_ROOT, 'data', 'provenance', 'game-logic-ir.json')

const STATEMENT_TAGS = new Set([
  'label',
  'menu',
  'assign',
  'if',
  'switch',
  'while',
  'break',
  'goto',
  'gosub',
  'jump',
  'farcall',
  'return',
  'returnmenu',
  'bg',
  'nar',
  'event',
  'opaque',
])

const EXPRESSION_OPS = new Set([
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  '&&',
  '||',
  '+',
  '-',
  '*',
  '/',
  '%',
  '!',
  'unknown',
])

const MENU_KINDS = new Set(['SELMSG', 'SELBTN', 'SEL'])
const ASSIGN_OPS = new Set(['=', '+=', '-='])
const EVENT_KINDS = new Set(['achievement', 'fuko_master'])

function escapeRegExp(value: unknown): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function splitArgs(args: string | null | undefined): string[] {
  const out: string[] = []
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

function paramName(param: unknown): { name: string; fallback: string | null } {
  const text = String(param || '').trim()
  const open = text.indexOf('(')
  if (open < 0) return { name: text, fallback: null }
  return { name: text.slice(0, open), fallback: text.slice(open + 1, text.lastIndexOf(')')) }
}

function substituteMacro(entry: IncEntry, argsText: string | null): string {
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

function createMacroResolver(
  parsedFiles: ParsedIncFile[],
  decisions: Map<string, boolean>,
): MacroResolver {
  const byName = new Map<string, IncEntry[]>()
  for (const file of parsedFiles) {
    for (const entry of file.entries) {
      if (!byName.has(entry.name)) byName.set(entry.name, [])
      byName.get(entry.name)?.push(entry)
    }
  }
  const pick = (entries: IncEntry[], argsText: string | null): IncEntry | null => {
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
    expand(name: string, argsText: string | null) {
      const entries = byName.get(name)
      if (!entries || !entries.length) return null
      if (decisions.get(name) !== true) return null
      const entry = pick(entries, argsText)
      if (!entry) return null
      if (entry.params) return substituteMacro(entry, argsText)
      return entry.body
    },
    exists(name: string) {
      return byName.has(name) || decisions.has(name)
    },
    isPresentation(name: string) {
      return decisions.get(name) === false
    },
  }
}

// Build a map from string-register (S[n]/K[n]) to the `@mes_str` serial that
// initialises it. The seven Fuko SELBTN menus reference such variables; the
// serials live in seen9070.ss's SWITCH cases.
export function buildSerialByRegister(
  sceneFiles: SourceFile[],
  symbols: SymbolTable,
): Map<string, number> {
  const map = new Map<string, number>()
  const conflict = new Set<string>()
  for (const file of sceneFiles) {
    const cleaned = stripBlockComments(String(file.source || '').replace(/^\uFEFF/, ''))
    for (const rawLine of cleaned.split(/\r?\n/)) {
      const line = stripLineComment(rawLine)
      const match = line.match(/(＠[^\s=+]+)\s*(?:\+=|=)\s*\(?\s*@mes_str\s*\(\s*(\d+)/)
      if (!match) continue
      const symbol = symbols.get(match[1])
      if (!symbol || symbol.kind !== 'register' || (symbol.scope !== 'S' && symbol.scope !== 'K')) continue
      const key = `${symbol.scope}[${symbol.slot}]`
      const serial = Number(match[2])
      if (map.has(key) && map.get(key) !== serial) conflict.add(key)
      else map.set(key, serial)
    }
  }
  for (const key of conflict) map.delete(key)
  return map
}

function sceneKeyOf(name: unknown): string | null {
  const match = String(name).match(/seen(\d{4})\.ss$/i)
  return match ? match[1] : null
}

function sortScenes<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => {
    const ka = sceneKeyOf(a.name) || a.name
    const kb = sceneKeyOf(b.name) || b.name
    return ka.localeCompare(kb)
  })
}

function mergeParserStats(target: ParserStats, stats: ParserStats): void {
  for (const [key, value] of Object.entries(stats)) {
    if (typeof value === 'number') target[key] = (target[key] || 0) + value
  }
}

function registerToken(register: Register): string {
  return `${register.scope}${register.slot}`
}

function collectUnknownCodes(scenes: Record<string, LogicBody>): Record<string, number> {
  const merged: Record<string, number> = {}
  for (const body of Object.values(scenes)) {
    walkExpressions(body, (ast) => {
      const stack = [ast]
      while (stack.length) {
        const value = stack.pop()
        if (!value || typeof value !== 'object') continue
        const node = value as { op?: string; code?: string; [key: string]: unknown }
        if (node.op === 'opaque') {
          const code = node.code ?? 'opaque'
          merged[code] = (merged[code] || 0) + 1
          continue
        }
        for (const key of ['left', 'right', 'value', 'source', 'needle']) {
          const child = node[key]
          if (child && typeof child === 'object') stack.push(child as unknown as ExprAst)
        }
      }
    })
  }
  return Object.fromEntries(Object.entries(merged).sort((a, b) => a[0].localeCompare(b[0])))
}

function collectLiveRegisters(scenes: Record<string, LogicBody>): Record<string, number[]> {
  const keys = new Set<string>()
  const visit = (body: LogicBody): void => {
    for (const node of body) {
      if (node.op === 'assign') keys.add(registerToken(node.reg))
      else if (node.op === 'menu' && node.var) keys.add(registerToken(node.var))
      else if (node.op === 'opaque') {
        for (const register of [...(node.reads || []), ...(node.writes || [])]) keys.add(register)
      } else if (node.op === 'if') {
        const stack: ExprAst[] = node.arms.map((arm) => arm.cond)
        while (stack.length) {
          const ast = stack.pop()
          if (!ast || typeof ast !== 'object') continue
          if (ast.op === 'reg') keys.add(registerToken(ast))
          const record = ast as unknown as Record<string, unknown>
          for (const key of ['left', 'right', 'value', 'source', 'needle']) {
            const child = record[key]
            if (child && typeof child === 'object') stack.push(child as unknown as ExprAst)
          }
        }
        for (const arm of node.arms) visit(arm.body)
        if (node.elseBody) visit(node.elseBody)
      } else if (node.op === 'switch') {
        for (const item of node.cases) visit(item.body)
      } else if (node.op === 'while') {
        visit(node.body)
      }
    }
  }
  for (const body of Object.values(scenes)) visit(body)
  return registersByScope(keys)
}

function narDigest(serials: number[]): string {
  return crypto.createHash('sha256').update(serials.join(',')).digest('hex').slice(0, 8)
}

function serializeExpr(ast: ExprAst | null | undefined): RawIrExpr {
  if (ast == null) throw new Error('missing expression AST')
  if (ast.op === 'lit') return ast.value
  if (ast.op === 'reg') return registerToken(ast)
  if (ast.op === 'opaque') return ['unknown', ast.code]
  if (ast.op === 'mes') return ['unknown', 'string-literal']
  if (ast.op === 'external') return ['unknown', 'player-name']
  if (ast.op === 'search') return ['unknown', 'string-search']
  if (ast.op === 'neg') return ['-', 0, serializeExpr(ast.value)]
  if (ast.op === '!') return ['!', serializeExpr(ast.value)]
  if ('left' in ast && 'right' in ast) {
    return [ast.op as BinaryOperator, serializeExpr(ast.left), serializeExpr(ast.right)]
  }
  throw new Error(`unsupported expression op: ${(ast as { op: string }).op}`)
}

function serializeSwitch(node: LogicSwitchNode): RawIrStatement {
  const cases: Array<[RawIrExpr, RawIrBody]> = []
  let defaultBody: RawIrBody | null = null
  for (const item of node.cases) {
    if (!item.values.length) {
      const body = serializeBody(item.body)
      defaultBody = defaultBody ? [...defaultBody, ...body] : body
      continue
    }
    const body = serializeBody(item.body)
    for (const value of item.values) cases.push([serializeExpr(value), body])
  }
  return ['switch', node.line, serializeExpr(node.expr), cases, defaultBody] as RawIrStatement
}

function serializeStatement(node: LogicNode): RawIrStatement {
  switch (node.op) {
    case 'label':
      return ['label', node.line, node.name]
    case 'menu': {
      // The four-element menu tuple intentionally omits its destination: the
      // locked contract is that the zero-based selected choice index is written
      // to F1089. Reject any source menu that targets a different register or
      // has no result register instead of silently dropping the destination.
      const destination = node.var ? `${node.var.scope}${node.var.slot}` : null
      if (destination !== 'F1089') {
        throw new Error(
          `unsupported menu destination at line ${node.line}: ${destination ?? 'none'} (expected F1089)`,
        )
      }
      const serials = node.choices.map((choice) => choice.serial)
      if (serials.some((serial) => !Number.isInteger(serial))) {
        throw new Error(`unresolved menu serial at line ${node.line}`)
      }
      return ['menu', node.line, node.kind as MenuKind, serials as number[]]
    }
    case 'assign':
      return [
        'assign',
        node.line,
        registerToken(node.reg),
        node.assignOp as '=' | '+=' | '-=',
        serializeExpr(node.expr),
      ]
    case 'if':
      return [
        'if',
        node.line,
        node.arms.map((arm) => [arm.line, serializeExpr(arm.cond), serializeBody(arm.body)]),
        node.elseBody ? serializeBody(node.elseBody) : null,
      ] as RawIrStatement
    case 'switch':
      return serializeSwitch(node)
    case 'while':
      return ['while', node.line, serializeExpr(node.cond), serializeBody(node.body)]
    case 'break':
      return ['break', node.line]
    case 'goto':
    case 'gosub':
      return [node.op, node.line, node.label]
    case 'jump':
    case 'farcall':
      return [node.op, node.line, node.scene, node.z ?? 0]
    case 'return':
    case 'returnmenu':
      return [node.op, node.line]
    case 'bg':
      return ['bg', node.line, node.asset]
    case 'nar': {
      const serials = node.serials
      if (!serials.length) throw new Error(`empty nar span at ${node.line}`)
      return ['nar', node.line, node.endLine, serials[0], serials[serials.length - 1], serials.length, narDigest(serials)]
    }
    case 'event':
      return ['event', node.line, node.kind, node.id]
    case 'cue':
      return ['opaque', node.line, node.cue, { reads: [], writes: [] }]
    case 'opaque':
      return [
        'opaque',
        node.line,
        node.target,
        {
          reads: [...new Set(node.reads || [])].sort(),
          writes: [...new Set(node.writes || [])].sort(),
        },
      ]
    default: {
      const fallback = node as unknown as { op: string; line: number }
      throw new Error(`unsupported statement op: ${fallback.op} at line ${fallback.line}`)
    }
  }
}

function serializeBody(body: LogicBody): RawIrBody {
  return body.map(serializeStatement)
}

function countTupleTags(scenes: Record<string, RawIrBody>): Record<string, number> {
  const counts: Record<string, number> = {}
  const walk = (body: RawIrBody): void => {
    for (const statement of body) {
      counts[statement[0]] = (counts[statement[0]] || 0) + 1
      if (statement[0] === 'if') {
        counts.arms = (counts.arms || 0) + statement[2].length
        for (const arm of statement[2]) walk(arm[2])
        if (statement[3]) {
          counts.else = (counts.else || 0) + 1
          walk(statement[3])
        }
      } else if (statement[0] === 'switch') {
        counts.cases = (counts.cases || 0) + statement[3].length
        for (const item of statement[3]) walk(item[1])
        if (statement[4]) {
          counts.default = (counts.default || 0) + 1
          walk(statement[4])
        }
      } else if (statement[0] === 'while') {
        walk(statement[3])
      }
    }
  }
  for (const body of Object.values(scenes)) walk(body)
  return Object.fromEntries(Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0])))
}

function collectMenuTuples(scenes: Record<string, RawIrBody>): IrMenuRecord[] {
  const menus: IrMenuRecord[] = []
  const walk = (scene: string, body: RawIrBody): void => {
    for (const statement of body) {
      if (statement[0] === 'menu') {
        menus.push({ scene, line: statement[1], kind: statement[2], serials: statement[3] })
      } else if (statement[0] === 'if') {
        for (const arm of statement[2]) walk(scene, arm[2])
        if (statement[3]) walk(scene, statement[3])
      } else if (statement[0] === 'switch') {
        for (const item of statement[3]) walk(scene, item[1])
        if (statement[4]) walk(scene, statement[4])
      } else if (statement[0] === 'while') {
        walk(scene, statement[3])
      }
    }
  }
  for (const [scene, body] of Object.entries(scenes)) walk(scene, body)
  return menus.sort(
    (a, b) => a.scene.localeCompare(b.scene) || a.line - b.line || a.kind.localeCompare(b.kind),
  )
}

// Compile from in-memory sources. `sceneFiles` and `incFiles` are
// [{ name, source }]; `provenance` is already hashed by the caller.
export function compileGameLogicIrDetailed({
  sceneFiles,
  incFiles,
  provenance,
  onUnknown,
}: CompileInput): { ir: RawIrDocument; stats: ExportStats } {
  const parsedIncs = incFiles.map((file) => parseInc(file.source, file.name))
  const localDefines = sceneFiles.map((file) => parseLocalDefines(file.source, file.name))
  const symbols = buildSymbolTable(parsedIncs, { sceneLocal: localDefines })
  const decisions = classifyEntries([...parsedIncs, ...localDefines])
  const macros = createMacroResolver([...parsedIncs, ...localDefines], decisions)
  const serialByRegister = buildSerialByRegister(sceneFiles, symbols)

  const scenes: Record<string, RawIrBody> = {}
  const internalScenes: Record<string, LogicBody> = {}
  const parserStats: ParserStats = {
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
    opaqueStatements: 0,
    forLoops: 0,
  }
  const unknownNames = new Map<string, number>()
  const parsedScenes: Array<{ key: string; file: SourceFile; parsed: ReturnType<typeof parseSceneIr> }> = []

  for (const file of sortScenes(sceneFiles)) {
    const key = sceneKeyOf(file.name)
    if (!key) continue
    if (OPAQUE_SCENES.has(key)) {
      scenes[key] = [['opaque', 1, 'opaque-scene', { reads: [], writes: [] }]] as RawIrBody
      continue
    }
    const parsed = parseSceneIr(file.source, file.name, {
      symbols,
      macros,
      serialByRegister,
    })
    parsedScenes.push({ key, file, parsed })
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
    internalScenes[item.key] = reducedBodies[item.key]
    scenes[item.key] = serializeBody(reducedBodies[item.key])
  }

  const menus = collectMenuTuples(scenes)
  if (onUnknown) onUnknown(unknownNames)

  // Report operation counts from the final tuple stream, not from the internal
  // pre-serialization tags: cues become opaque and that must not disagree with
  // the committed snapshot.
  const opCounts = countTupleTags(scenes)
  const live = collectLiveRegisters(reducedBodies)
  const unknown = collectUnknownCodes(reducedBodies)
  const sceneEntries = sortScenes(sceneFiles).filter((file) => sceneKeyOf(file.name))
  const sourceLines = sceneEntries.reduce((sum, file) => sum + String(file.source).split(/\r?\n/).length, 0)
  const sourceBytes = sceneEntries.reduce((sum, file) => sum + Buffer.byteLength(file.source), 0)
  const menuChoices = menus.reduce((sum, menu) => sum + menu.serials.length, 0)
  const liveCount: Record<string, number> = Object.fromEntries(
    Object.entries(live).map(([scope, slots]) => [scope, slots.length]),
  )

  const ir: RawIrDocument = {
    schemaVersion: 1,
    provenance: {
      appId: provenance.appId,
      buildId: provenance.buildId,
      depotId: provenance.depotId,
      scenePck: provenance.scenePck,
      includes: provenance.includes,
    },
    menus,
    scenes,
  }

  const stats: ExportStats = {
    sceneFiles: sceneEntries.length,
    sourceLines,
    sourceBytes,
    incFiles: incFiles.length,
    rawMenus: parserStats.rawMenus,
    menus: menus.length,
    menuChoices,
    dynamicSlots: parsedScenes.reduce(
      (sum, item) => sum + item.parsed.menus.reduce((count, menu) => count + menu.dynamic, 0),
      0,
    ),
    variableSerials: parsedScenes.reduce(
      (sum, item) =>
        sum +
        item.parsed.menus.reduce(
          (count, menu) => count + menu.choices.filter((choice) => choice.serialEvidence === 'variable').length,
          0,
        ),
      0,
    ),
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
  }

  return { ir, stats }
}

export function compileGameLogicIr(input: CompileInput): RawIrDocument {
  return compileGameLogicIrDetailed(input).ir
}

// Reject game text and any string outside the structural vocabulary. The JSON
// Schema is the exact shape contract; this check is the exporter's standalone
// defence against accidentally writing dialogue before validation runs.
export function assertNoGameText(value: unknown, trail = '$'): void {
  if (value == null) return
  if (typeof value === 'number' || typeof value === 'boolean') return
  if (typeof value === 'string') {
    if (/[^\x20-\x7E]/.test(value)) throw new Error(`non-ASCII string at ${trail}`)
    const allowed =
      STATEMENT_TAGS.has(value) ||
      EXPRESSION_OPS.has(value) ||
      MENU_KINDS.has(value) ||
      ASSIGN_OPS.has(value) ||
      EVENT_KINDS.has(value) ||
      /^[FGZALKS][0-9]+$/.test(value) ||
      /^seen\d{4}\.ss$/.test(value) ||
      /^[0-9]{4}$/.test(value) ||
      /^[0-9]+$/.test(value) ||
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ||
      /^[a-z][a-z0-9-]*$/.test(value) ||
      /^[A-Za-z0-9_.-]+\.(?:pck|inc)$/.test(value) ||
      /^[0-9a-f]{8}$/.test(value) ||
      /^[0-9a-f]{64}$/.test(value)
    if (!allowed) throw new Error(`unexpected string "${value}" at ${trail}`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoGameText(item, `${trail}[${index}]`))
    return
  }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    assertNoGameText(item, `${trail}.${key}`)
  }
}

// Domain self-check for properties the flat JSON Schema cannot express:
// exact top-level keys, menu-index/scene equality, no schema pointer, and no
// adjacent uncoalesced nar tuples in any block.
export function checkIrDomain(ir: RawIrDocument): string[] {
  const errors: string[] = []
  const topKeys = Object.keys(ir)
  if (JSON.stringify(topKeys) !== JSON.stringify(['schemaVersion', 'provenance', 'menus', 'scenes'])) {
    errors.push(`unexpected top-level keys: ${topKeys.join(', ')}`)
  }
  if (ir.schemaVersion !== 1) errors.push(`schemaVersion must be 1 (got ${ir.schemaVersion})`)
  if ('$schema' in ir) errors.push('snapshot must not contain a schema pointer')

  const indexed: IrMenuRecord[] = []
  const visitBlock = (scene: string, body: RawIrBody, trail: string): void => {
    if (!Array.isArray(body)) {
      errors.push(`${trail}: scene body is not an array`)
      return
    }
    let previousWasNar = false
    for (const statement of body) {
      if (!Array.isArray(statement) || !STATEMENT_TAGS.has(statement[0])) {
        errors.push(`${trail}: unknown statement tag ${JSON.stringify(statement?.[0])}`)
        previousWasNar = false
        continue
      }
      if (statement[0] === 'menu') {
        indexed.push({ scene, line: statement[1], kind: statement[2], serials: statement[3] })
      }
      if (statement[0] === 'nar' && previousWasNar) {
        errors.push(`${trail}: adjacent uncoalesced nar at line ${statement[1]}`)
      }
      previousWasNar = statement[0] === 'nar'
      if (statement[0] === 'if') {
        statement[2].forEach((arm, index) => visitBlock(scene, arm[2], `${trail}.if[${index}]`))
        if (statement[3]) visitBlock(scene, statement[3], `${trail}.else`)
      } else if (statement[0] === 'switch') {
        statement[3].forEach((item, index) => visitBlock(scene, item[1], `${trail}.case[${index}]`))
        if (statement[4]) visitBlock(scene, statement[4], `${trail}.default`)
      } else if (statement[0] === 'while') {
        visitBlock(scene, statement[3], `${trail}.while`)
      }
    }
  }
  for (const [scene, body] of Object.entries(ir.scenes || {})) {
    if (!/^[0-9]{4}$/.test(scene)) errors.push(`invalid scene id: ${scene}`)
    visitBlock(scene, body, scene)
  }

  const indexKey = (menu: IrMenuRecord): string =>
    `${menu.scene}:${menu.line}:${menu.kind}:${menu.serials.join(',')}`
  const sceneIndex = indexed.map(indexKey).sort()
  const menuIndex = (ir.menus || []).map(indexKey).sort()
  if (JSON.stringify(sceneIndex) !== JSON.stringify(menuIndex)) {
    errors.push('top-level menu index does not match menu tuples in scenes')
  }
  const unique = new Set(menuIndex)
  if (unique.size !== menuIndex.length) errors.push('duplicate menu index entries')

  return errors
}

export function serializeIr(ir: RawIrDocument): string {
  const head = {
    schemaVersion: ir.schemaVersion,
    provenance: ir.provenance,
    menus: ir.menus,
  }
  const headJson = JSON.stringify(head, null, 2)
  const headBody = headJson.slice(0, headJson.lastIndexOf('\n}'))
  const sceneKeys = Object.keys(ir.scenes)
  const scenesBody = sceneKeys.length
    ? `  "scenes": {\n${sceneKeys
        .map((key) => `    ${JSON.stringify(key)}: ${JSON.stringify(ir.scenes[key])}`)
        .join(',\n')}\n  }`
    : '  "scenes": {}'
  return `${headBody},\n${scenesBody}\n}\n`
}

export function checkSerializedIr(text: string, ir: RawIrDocument): string[] {
  const errors: string[] = []
  const sceneKeys = Object.keys(ir.scenes)
  const lines = text.split('\n')
  const sceneLines = lines.filter((line) => /^ {4}"[0-9]{4}": \[/.test(line))
  if (sceneLines.length !== sceneKeys.length) {
    errors.push(`expected ${sceneKeys.length} one-line scenes, found ${sceneLines.length}`)
  }
  for (const line of sceneLines) {
    if (!/^ {4}"[0-9]{4}": \[.*\][,]?$/.test(line)) errors.push(`scene line is not compact: ${line.slice(0, 40)}`)
  }
  if (lines.some((line) => /^ {4}"[0-9]{4}": \{$/.test(line))) errors.push('scene body is pretty-printed')
  try {
    const parsed = JSON.parse(text)
    if (JSON.stringify(parsed) !== JSON.stringify(ir)) errors.push('serialized text does not round-trip')
  } catch (error) {
    errors.push(`serialized text is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  return errors
}

function sha256(buffer: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function readSource(file: string): string {
  return fs.readFileSync(file, 'utf8')
}

function findPck(ssDir: string): string | null {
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

export function loadInputs(
  ssDir: string,
  pckPath?: string | null,
): { sceneFiles: SourceFile[]; incFiles: SourceFile[]; provenance: IrProvenance } {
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
  }
  return { sceneFiles, incFiles, provenance }
}

function summarize(ir: RawIrDocument, stats: ExportStats, json: string): string[] {
  const live = stats.liveRegisters
  const unknownEntries = Object.entries(stats.unknown)
  return [
    `build ${ir.provenance.buildId}: ${stats.sceneFiles} story scenes, ${stats.incFiles} includes`,
    `menus: ${stats.menus} occurrences, ${stats.menuChoices} slots (${stats.variableSerials} variable-backed serials, ${stats.dynamicSlots} unresolved)`,
    `logic: ${stats.guards} guards, ${stats.assignments} assignments, ${stats.opCounts.nar || 0} narrative spans, ${stats.opCounts.bg || 0} backgrounds, ${stats.opCounts.opaque || 0} opaque boundaries`,
    `live registers: F=${live.F || 0} G=${live.G || 0} Z=${live.Z || 0} A=${live.A || 0} L=${live.L || 0} S=${live.S || 0} K=${live.K || 0}`,
    `opaque scenes: ${stats.opaqueScenes.join(', ') || 'none'}`,
    `unknown expression codes: ${unknownEntries.length ? unknownEntries.map(([code, count]) => `${code}=${count}`).join(', ') : 'none'}`,
    `size: ${Buffer.byteLength(json)} bytes (${zlib.gzipSync(Buffer.from(json)).length} gzipped)`,
  ]
}

function buildFromDisk(
  ssDir: string,
  pckPath: string | null | undefined,
  onUnknown?: (names: Map<string, number>) => void,
): { ir: RawIrDocument; stats: ExportStats } {
  const { sceneFiles, incFiles, provenance } = loadInputs(ssDir, pckPath)
  const built = compileGameLogicIrDetailed({ sceneFiles, incFiles, provenance, onUnknown })
  assertNoGameText(built.ir)
  const domainErrors = checkIrDomain(built.ir)
  if (domainErrors.length) throw new Error(`IR self-check failed:\n${domainErrors.join('\n')}`)
  return built
}

function writeOrCheck(
  built: { ir: RawIrDocument; stats: ExportStats },
  outFile: string,
  check: boolean,
): number {
  const json = serializeIr(built.ir)
  const serializationErrors = checkSerializedIr(json, built.ir)
  if (serializationErrors.length) {
    console.error(`IR serialization self-check failed:\n${serializationErrors.join('\n')}`)
    return 1
  }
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
    try {
      const committed = JSON.parse(existing)
      const errors = checkIrDomain(committed)
      if (errors.length) throw new Error(errors.join('\n'))
      assertNoGameText(committed)
    } catch (error) {
      console.error(
        `committed IR fails self-check: ${error instanceof Error ? error.message : String(error)}`,
      )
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
    '  node scripts/export-game-logic-ir.ts [--ss-dir <dir>] [--pck <SceneZH.pck>] [--out <file>]',
    '  node scripts/export-game-logic-ir.ts --check [--ss-dir <dir>]',
    '  node scripts/export-game-logic-ir.ts --test',
    '',
    'Environment:',
    '  CLANNAD_SS_DIR  extracted Build 6751983 directory (.ss + .inc)',
    '  CLANNAD_PCK     path to SceneZH.pck (auto-detected when omitted)',
  ].join('\n')
}

function parseArgs(argv: string[]): ExportCliOptions {
  const options: ExportCliOptions = {
    ssDir: process.env.CLANNAD_SS_DIR || null,
    pck: null,
    out: DEFAULT_OUT,
    check: false,
    test: false,
    verbose: false,
    help: false,
  }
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

async function runTests(): Promise<number> {
  const { runIrSuite } = await import('./siglus/ir-fixtures.ts')
  const suite = await runIrSuite({
    compile: compileGameLogicIr,
    compileDetailed: compileGameLogicIrDetailed,
    assertNoGameText,
    checkIrDomain,
    serializeIr,
    checkSerializedIr,
  })
  console.log('Formal Game Logic IR suite')
  for (const item of suite.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  console.log(`\n${suite.passed ? 'PASS' : 'FAIL'}: ${suite.cases.length} fixture cases`)
  return suite.passed ? 0 : 1
}

async function main(): Promise<number> {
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
  let unknownNames = new Map<string, number>()
  const first = buildFromDisk(ssDir, options.pck, (names) => {
    unknownNames = names
  })
  const second = buildFromDisk(ssDir, options.pck)
  const firstJson = serializeIr(first.ir)
  const secondJson = serializeIr(second.ir)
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
    console.log(summarize(first.ir, first.stats, firstJson).join('\n'))
    console.log(`written: ${options.out}`)
  }
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
