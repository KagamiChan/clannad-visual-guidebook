#!/usr/bin/env node
// Read-only, offline verifier for the CLANNAD guidebook <-> Formal Game Logic IR.
//
//   node scripts/verify-script-consistency.ts [--ir data/provenance/game-logic-ir.json]
//                                             [--section <sectionId>] [--json <outPath>] [--test]
//
// Exit codes (locked PR 2 contract):
//   0  0 ERROR findings
//   1  >=1 ERROR finding, or a --test failure
//   2  invalid CLI arguments, unreadable input, or an invalid IR snapshot
//
// The verifier reads only data/provenance/game-logic-ir.json (schemaVersion 1,
// compact statement tuples) and the guide JSON under data/. It never writes
// under data/, web/ or guidebook/; the optional JSON report is written where
// the caller asks.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { indexIr } from './siglus/ir-model.ts'
import { validateIrAgainstSchema } from './siglus/schema-validate.ts'
import { buildReport, RULES } from './siglus/verify-report.ts'
import { runIrVerifierSuite } from './siglus/ir-verifier-fixtures.ts'
import type {
  BuildReportResult,
  FindingsReport,
  RawIrDocument,
  ReportSummary,
  Rule,
} from './siglus/types.ts'

interface VerifierCliOptions {
  ir: string | null
  section: string | null
  json: string | null
  test: boolean
  help: boolean
  error: string | null
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function usage() {
  return [
    'Usage:',
    '  node scripts/verify-script-consistency.ts [--ir <file>] [--section <sectionId>] [--json <file>] [--test]',
    '',
    'Exit codes:',
    '  0  0 ERROR findings',
    '  1  >=1 ERROR finding, or a --test failure',
    '  2  invalid CLI arguments, unreadable input, or invalid IR',
  ].join('\n')
}

function parseArgs(argv: string[]): VerifierCliOptions {
  const options: VerifierCliOptions = {
    ir: null,
    section: null,
    json: null,
    test: false,
    help: false,
    error: null,
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next == null || next === '' || next.startsWith('--')) {
        options.error = `${arg} requires a value`
        return null
      }
      index++
      return next
    }
    if (arg === '--test') options.test = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--ir') {
      const next = value()
      if (next == null) break
      options.ir = next
    } else if (arg.startsWith('--ir=')) {
      const next = arg.slice('--ir='.length)
      if (!next) options.error = '--ir requires a value'
      else options.ir = next
    } else if (arg === '--section') {
      const next = value()
      if (next == null) break
      options.section = next
    } else if (arg.startsWith('--section=')) {
      const next = arg.slice('--section='.length)
      if (!next) options.error = '--section requires a value'
      else options.section = next
    } else if (arg === '--json') {
      const next = value()
      if (next == null) break
      options.json = next
    } else if (arg.startsWith('--json=')) {
      const next = arg.slice('--json='.length)
      if (!next) options.error = '--json requires a value'
      else options.json = next
    } else {
      options.error = `unknown argument: ${arg}`
    }
  }
  return options
}

function printReport(
  report: FindingsReport,
  summary: ReportSummary,
  options: { json: string | null },
  irPath: string,
): void {
  const counts = report.counts
  const coverage = report.coverage
  console.log('Guide/IR consistency verifier (Phase 2 baseline report)')
  console.log(`IR: ${path.relative(process.cwd(), irPath) || irPath}   sha256: ${report.irSha256.slice(0, 16)}...`)
  console.log(
    `scenes: ${summary.irScenes}   IR menus: ${summary.irMenus}   guide: ${summary.guideSections} sections, ${summary.guideMenus} menu occurrences (${summary.liveMenus} live)`,
  )
  console.log(`live menu coverage: ${coverage.liveMenusMatched}/${coverage.liveMenusTotal} exact IR matches`)
  if (coverage.unmatched.length) {
    for (const item of coverage.unmatched.slice(0, 20)) {
      console.log(
        `  unmatched ${item.sectionId || '?'} ${item.nodeId || '?'} ${item.scene}:${item.line} reason=${item.reason}`,
      )
    }
    if (coverage.unmatched.length > 20) console.log(`  ... ${coverage.unmatched.length - 20} more`)
  }
  console.log(
    `findings: ${counts.error} ERROR, ${counts.warn} WARN, ${counts.evidenceGap} EVIDENCE_GAP, ${counts.info} INFO`,
  )
  console.log(
    `rules: ${RULES.map((rule) => `${rule}=${summary.rules[rule as Rule] || 0}`).join(' ')}`,
  )
  const byCode = new Map<string, number>()
  for (const finding of report.findings) {
    const witness = finding.witness as { code?: string } | null
    const code: string = witness?.code || finding.rule
    byCode.set(code, (byCode.get(code) || 0) + 1)
  }
  const topCodes = [...byCode.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  if (topCodes.length) console.log(`top codes: ${topCodes.map(([code, count]) => `${code}=${count}`).join(', ')}`)
  for (const level of ['ERROR', 'WARN']) {
    const list = report.findings.filter((finding) => finding.level === level)
    if (!list.length) continue
    console.log(`\n${level} (${list.length})`)
    for (const finding of list.slice(0, 25)) {
      const where = [
        finding.sectionId ? `section=${finding.sectionId}` : null,
        finding.nodeId ? `node=${finding.nodeId}` : null,
        finding.scene ? `scene=${finding.scene}` : null,
        finding.line != null ? `line=${finding.line}` : null,
      ]
        .filter(Boolean)
        .join(' ')
      console.log(`  ${finding.rule} ${where} :: ${finding.message}`)
    }
    if (list.length > 25) console.log(`  ... ${list.length - 25} more`)
  }
  console.log(`\nresult: ${counts.error ? 'FAIL' : 'PASS'}`)
  if (options.json) console.log(`report: ${options.json}`)
}

export function runReal(
  options: VerifierCliOptions,
  { dataRoot }: { dataRoot: string },
): number {
  const irPath = path.resolve(options.ir || path.join(dataRoot, 'provenance', 'game-logic-ir.json'))
  if (!fs.existsSync(irPath) || !fs.statSync(irPath).isFile()) {
    console.error(`IR snapshot is not readable: ${irPath}`)
    return 2
  }
  let raw: unknown
  try {
    raw = readJson(irPath)
  } catch (error) {
    console.error(`IR snapshot is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
    return 2
  }
  const schema = validateIrAgainstSchema(raw)
  if (!schema.valid) {
    console.error(`IR snapshot does not match data/provenance/game-logic-ir.schema.json: ${irPath}`)
    for (const error of schema.errors.slice(0, 20)) console.error(`  ${error}`)
    if (schema.errors.length > 20) console.error(`  ... ${schema.errors.length - 20} more`)
    return 2
  }
  let built: BuildReportResult
  try {
    built = buildReport({ ir: indexIr(raw as RawIrDocument), irPath, dataRoot, section: options.section })
  } catch (error) {
    console.error(error instanceof Error ? error.stack || error.message : String(error))
    return 2
  }
  if ('error' in built) {
    console.error(built.error)
    return 2
  }
  const { report, summary } = built
  if (options.json) {
    const target = path.resolve(options.json)
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`)
    } catch (error) {
      console.error(`cannot write report: ${error instanceof Error ? error.message : String(error)}`)
      return 2
    }
  }
  printReport(report, summary, options, irPath)
  return report.counts.error ? 1 : 0
}

export function runTests() {
  const suite = runIrVerifierSuite()
  console.log('Guide/IR verifier fixture + mutation suite')
  for (const item of suite.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  console.log(`\n${suite.passed ? 'PASS' : 'FAIL'}: ${suite.cases.length} cases`)
  return suite.passed ? 0 : 1
}

// Testable CLI entry point. `dataRoot` lets the fixture suite run against a
// synthetic guide without adding any extra production flag.
export function runCli(
  argv: string[],
  { dataRoot = path.join(ROOT, 'data') }: { dataRoot?: string } = {},
): number {
  const options = parseArgs(argv)
  if (options.error || options.help) {
    if (options.error) console.error(options.error)
    console.log(usage())
    return options.error ? 2 : 0
  }
  if (options.test) return runTests()
  return runReal(options, { dataRoot })
}

function main() {
  return runCli(process.argv.slice(2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
