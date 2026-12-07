#!/usr/bin/env node
// Read-only static verifier for CLANNAD guidebook <-> Formal Game Logic IR.
//
// Default (PR 2): consume the committed, text-free IR snapshot offline.
//
//   node scripts/verify-script-consistency.mjs [--section <route/page>] [--json <file>] [--gate]
//   node scripts/verify-script-consistency.mjs --test
//
// Optional deep mode with locally extracted Steam scripts (not used by CI):
//
//   CLANNAD_SS_DIR=<extracted Build 6751983 directory> node scripts/verify-script-consistency.mjs --ss-dir <dir>
//
// Exit codes:
//   0  report produced (ERROR findings are reported but do not gate by default)
//   1  --gate with ERROR findings, or a fixture/mutation failure
//   2  invalid arguments or unreadable inputs
//
// The verifier never writes under data/, guidebook/ or web/. Reports may only be
// written inside the repository tmp/ directory.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { buildIrScenes } from './siglus/ir-model.mjs'
import { prepareModel, runChecks } from './siglus/verify.mjs'
import { runIrChecks } from './siglus/ir-checks.mjs'
import { CONDITION_WITNESSES, OUTCOME_WITNESSES, OUTCOME_PILOT } from './siglus/witnesses.mjs'
import { runFixtureSuite } from './siglus/fixtures.mjs'
import { runIrVerifierSuite } from './siglus/ir-verifier-fixtures.mjs'
import { parseScene } from './siglus/parse-ss.mjs'
import { buildCfg } from './siglus/build-cfg.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const DEFAULT_IR = path.join(DATA, 'provenance', 'game-logic-ir.json')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function walkJson(dir) {
  const files = []
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walkJson(file))
    else if (entry.name.endsWith('.json')) files.push(file)
  }
  return files
}

function loadGuide(dataDir = DATA) {
  const pages = fs
    .readdirSync(path.join(dataDir, 'menus', 'pages'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson(path.join(dataDir, 'menus', 'pages', name)))
    .sort((a, b) => a.page - b.page)
  const sections = walkJson(path.join(dataDir, 'sections'))
    .map(readJson)
    .sort((a, b) => String(a.sectionId).localeCompare(String(b.sectionId)))
  return { pages, sections }
}

function loadSsScenes(ssDir) {
  const scenes = new Map()
  const files = fs
    .readdirSync(ssDir)
    .filter((name) => name.toLowerCase().endsWith('.ss'))
    .sort()
  for (const name of files) {
    const source = fs.readFileSync(path.join(ssDir, name), 'utf8')
    const scene = parseScene(source, name)
    scenes.set(scene.sceneKey, { scene, cfg: buildCfg(scene) })
  }
  return { scenes, fileCount: files.length }
}

function parseArgs(argv) {
  const options = {
    ssDir: null,
    ir: DEFAULT_IR,
    data: DATA,
    section: null,
    json: null,
    test: false,
    gate: false,
    help: false,
  }
  const requireValue = (flag) => {
    const value = argv[options.index + 1]
    if (value == null || value.startsWith('--') || value === '') {
      options.error = `${flag} requires a value`
      return null
    }
    options.index++
    return value
  }
  options.index = 0
  for (; options.index < argv.length; options.index++) {
    const arg = argv[options.index]
    if (arg === '--test') options.test = true
    else if (arg === '--gate' || arg === '--require-clean') options.gate = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--ss-dir') {
      const value = requireValue('--ss-dir')
      if (value == null) break
      options.ssDir = value
    } else if (arg.startsWith('--ss-dir=')) {
      const value = arg.slice('--ss-dir='.length)
      if (!value) options.error = '--ss-dir requires a value'
      else options.ssDir = value
    } else if (arg === '--ir') {
      const value = requireValue('--ir')
      if (value == null) break
      options.ir = value
    } else if (arg.startsWith('--ir=')) {
      const value = arg.slice('--ir='.length)
      if (!value) options.error = '--ir requires a value'
      else options.ir = value
    } else if (arg === '--data') {
      const value = requireValue('--data')
      if (value == null) break
      options.data = path.resolve(value)
    } else if (arg.startsWith('--data=')) {
      const value = arg.slice('--data='.length)
      if (!value) options.error = '--data requires a value'
      else options.data = path.resolve(value)
    } else if (arg === '--section') {
      const value = requireValue('--section')
      if (value == null) break
      options.section = value
    } else if (arg.startsWith('--section=')) {
      const value = arg.slice('--section='.length)
      if (!value) options.error = '--section requires a value'
      else options.section = value
    } else if (arg === '--json') {
      const value = requireValue('--json')
      if (value == null) break
      options.json = value
    } else if (arg.startsWith('--json=')) {
      const value = arg.slice('--json='.length)
      if (!value) options.error = '--json requires a value'
      else options.json = value
    } else {
      options.error = `unknown argument: ${arg}`
    }
  }
  delete options.index
  return options
}

function validateReportTarget(jsonPath) {
  const target = path.resolve(jsonPath)
  const tmpRoot = path.resolve(ROOT, 'tmp')
  const relative = path.relative(tmpRoot, target)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return { error: '--json must write inside the repository tmp/ directory' }
  }
  if (fs.existsSync(target) && !fs.statSync(target).isFile()) {
    return { error: '--json target exists and is not a regular file' }
  }
  return { target }
}

function usage() {
  return [
    'Usage:',
    '  node scripts/verify-script-consistency.mjs [--ir <file>] [--section <route/page>] [--json <file>] [--gate]',
    '  node scripts/verify-script-consistency.mjs --ss-dir <dir> [--section <route/page>] [--json <file>] [--gate]',
    '  node scripts/verify-script-consistency.mjs --test',
    '',
    'Default mode reads data/provenance/game-logic-ir.json and needs no game files.',
    '',
    'Options:',
    '  --ir <file>        alternative committed IR snapshot',
    '  --data <dir>       alternative guide data root (default data/)',
    '  --ss-dir <dir>     legacy deep mode using extracted Build 6751983 .ss files',
    '  --section <id>     restrict guide checks to one section id',
    '  --json <file>      write a JSON report inside tmp/',
    '  --gate             exit 1 when ERROR findings exist (enable after PR 4)',
    '  --test             run synthetic IR/mutation and legacy fixture suites',
    '',
    'Exit codes:',
    '  0  report produced (ERRORs reported but not gating unless --gate)',
    '  1  --gate with ERROR findings, or fixture failure',
    '  2  invalid arguments or unreadable inputs',
  ].join('\n')
}

function fileSha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function dataSummary(pages, sections) {
  let nodes = 0
  let edges = 0
  let menus = 0
  let live = 0
  for (const section of sections) {
    nodes += section.nodes?.length || 0
    edges += section.edges?.length || 0
  }
  for (const page of pages) {
    for (const menu of page.menus || []) {
      menus++
      if (menu.role === 'live-choice') live++
    }
  }
  return { pages: pages.length, sections: sections.length, nodes, edges, menus, liveMenus: live }
}

function printFindings(findings, level, limit) {
  const list = findings.filter((finding) => finding.level === level)
  if (!list.length) return
  console.log(`\n${level} (${list.length})`)
  for (const finding of list.slice(0, limit)) {
    const parts = [finding.code]
    if (finding.sectionId) parts.push(`section=${finding.sectionId}`)
    if (finding.menuId) parts.push(`menu=${finding.menuId}`)
    if (finding.scene) parts.push(`scene=${finding.scene}`)
    if (finding.line != null) parts.push(`line=${finding.line}`)
    if (finding.nodeId) parts.push(`node=${finding.nodeId}`)
    if (finding.targetLine != null) parts.push(`targetLine=${finding.targetLine}`)
    if (finding.reason) parts.push(`reason=${finding.reason}`)
    console.log('  ' + parts.join(' '))
    if (finding.sites) {
      for (const site of finding.sites.slice(0, limit)) console.log('    site ' + JSON.stringify(site))
    }
  }
  if (list.length > limit) console.log(`  ... ${list.length - limit} more`)
}

function mergeFindings(legacy, extra) {
  const provenSuccessors = new Set(
    extra
      .filter((finding) => finding.level === 'ERROR' && finding.code === 'MISSING_FEASIBLE_SUCCESSOR')
      .map((finding) => `${finding.menuId}:${finding.index}`),
  )
  const delayedMenus = new Set(
    extra.filter((finding) => finding.code === 'DELAYED_DISPATCH_MODELED').map((finding) => finding.menuId),
  )
  const legacyKept = legacy.filter((finding) => {
    if (finding.level === 'EVIDENCE_GAP' && finding.code === 'MENU_DISPATCH_UNRESOLVED') {
      return !delayedMenus.has(finding.menuId)
    }
    if (finding.level !== 'EVIDENCE_GAP') return true
    if (
      !['SUCCESSOR_FLAG_DEPENDENT', 'AMBIGUOUS_SUCCESSOR_MENUS', 'SUCCESSOR_NOT_DETERMINISTIC'].includes(
        finding.code,
      )
    ) {
      return true
    }
    const key = `${finding.menuId}:${finding.index}`
    return !provenSuccessors.has(key)
  })
  return [...legacyKept, ...extra]
}

function gapSummary(findings) {
  const summary = {}
  for (const item of findings) {
    if (item.level !== 'EVIDENCE_GAP') continue
    summary[item.code] = (summary[item.code] || 0) + 1
  }
  return Object.fromEntries(Object.entries(summary).sort((a, b) => b[1] - a[1]))
}

function reviewItems(findings) {
  const reviewCodes = new Set([
    'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION',
    'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH',
    'ENDING_TERMINAL_UNPROVEN',
    'ENDING_PRESENTATION_AMBIGUOUS',
    'ENDING_PRESENTATION_UNOBSERVED',
    'MERGED_RETRY_QUIT_ENDING_REVIEW',
    'MERGED_QUIT_DISTINCT_ENDING_WITNESS',
    'ENDING_WITNESS_MATCH',
    'ENDING_WITNESS_VERIFIED',
    'ENDING_WITNESS_MISMATCH',
    'ENDING_WITNESS_MISSING',
    'ENDING_WITNESS_UNRESOLVED',
    'ENDING_ENTRY_UNANCHORED',
  ])
  const map = new Map()
  for (const finding of findings) {
    if (!reviewCodes.has(finding.code)) continue
    const key = `${finding.sectionId || ''}:${finding.nodeId || finding.nodes?.join(',') || finding.code}`
    const entry = map.get(key) || {
      sectionId: finding.sectionId || null,
      nodeId: finding.nodeId || null,
      nodes: finding.nodes || null,
      status: 'unknown',
      reasons: [],
      evidence: [],
    }
    if (finding.level === 'ERROR') entry.status = 'distinct-presentations-error'
    else if (
      finding.code === 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH' ||
      finding.code === 'ENDING_WITNESS_MATCH' ||
      finding.code === 'ENDING_WITNESS_VERIFIED'
    ) {
      entry.status = 'same-presentation'
    } else if (entry.status === 'unknown') entry.status = 'unproven'
    if (finding.reason && !entry.reasons.includes(finding.reason)) entry.reasons.push(finding.reason)
    if (finding.sources) entry.evidence.push(finding.sources)
    map.set(key, entry)
  }
  return [...map.values()]
}

function limitations(irChecks, counts) {
  const items = [
    'Guide condition cards carry no script anchor. Rule 4 proves exact choice/guard-value consumption only for an exact choiceRef; parent-card conditionRefs are reported as partial dependence, never as card-specific verification.',
    'Guarded successor witnesses that require a nonzero pre-existing register not written on the traversed path are EVIDENCE_GAP: the committed IR has no save/route anchor to prove incoming reachability. Finite domains are still used to prune impossible fall-throughs.',
    'includesSkipped is accepted only for an exact choiceRef whose bypass reaches the referenced choice arm. A parent-card claim is a card-specific gap; a bypass that only reaches another arm is an ERROR.',
    'The IR erases presentation-only guards and writes. Flags consumed only by dialogue/ending movies (for example the P47 teacher-role pilot) therefore surface as EVIDENCE_GAP offline until the compiler retains their narrative witnesses.',
    'Editorial rule: distinct script-backed terminal presentation sequences in a merged quit are distinct endings and must be separate named/numbered guide nodes. Rule 3 compares narrative spans after the last menu plus the terminal scene/kind; earlier dialogue variance is ignored, and a bare RETURN line difference is not an ending difference.',
    'Merged quits are proven only when every source resolves to one complete anchored, state-supported terminal trace. Unknown anchors, incoming nonzero state or multiple terminal presentations remain EVIDENCE_GAP; report.review lists the concrete nodes to check.',
    'Edge endingWitness is verified for every supplied edge, including singleton split entries, with exact line↔serial pairing (endpoint or per-line index). A contiguous serial range is not a Cartesian product; moving a serial to another line in the same span is ENDING_WITNESS_MISMATCH.',
    'Staging/background observations use their asset ID as the equivalence token, so the same asset on different lines is the same resource; distinct assets in terminal staging are distinct ending presentations. Split entries without a witness in a witnessed section are ENDING_ENTRY_UNANCHORED gaps.',
    'Local Game Over vs return-to-main cannot be separated without edge witnesses. events/24 is proven once its ten incoming edges carry endingWitness; events/25/30/48 remain MERGED_RETRY_QUIT_ENDING_REVIEW gaps until their entries are anchored.',
    'IR reductions collapse guards whose branches are identical. Menus whose immediate dispatch is not structural are walked with normal menu semantics (selection register + statement after the menu); the legacy structural check gap is replaced by an INFO once the walker covers it.',
    'Paths that depend on opaque engine state, external values, string search, unknown call effects or the traversal budget are reported as EVIDENCE_GAP, never as concrete witnesses.',
  ]
  if (counts.ERROR) {
    items.push(
      `${counts.ERROR} proven ERROR(s) are present in the current baseline. Per the plan, the hard 0 ERROR CI gate is deferred until PR 4 fixes them.`,
    )
  }
  return items
}

function runReal(options) {
  const { pages, sections } = loadGuide(options.data)
  if (options.section && !sections.some((section) => section.sectionId === options.section)) {
    console.error(`unknown section: ${options.section}`)
    return 2
  }
  let reportTarget = null
  if (options.json) {
    const validation = validateReportTarget(options.json)
    if (validation.error) {
      console.error(validation.error)
      return 2
    }
    reportTarget = validation.target
  }

  const mode = options.ssDir ? 'ss-dir' : 'ir'
  let scenes
  if (options.ssDir) {
    const ssDir = path.resolve(options.ssDir)
    if (!fs.existsSync(ssDir) || !fs.statSync(ssDir).isDirectory()) {
      console.error(`.ss directory is not readable: ${ssDir}`)
      return 2
    }
    // Legacy deep mode: parse local scripts; IR-native checks still run against
    // the committed snapshot so their coverage is reported.
    return runLegacyDeep(options, { ssDir, pages, sections, reportTarget })
  }

  const irPath = path.resolve(options.ir)
  if (!fs.existsSync(irPath) || !fs.statSync(irPath).isFile()) {
    console.error(`IR snapshot is not readable: ${irPath}`)
    return 2
  }
  const ir = readJson(irPath)
  if (ir.format !== 'clannad-game-logic-ir') {
    console.error(`not a clannad-game-logic-ir snapshot: ${irPath}`)
    return 2
  }
  const t0 = process.hrtime.bigint()
  scenes = buildIrScenes(ir)
  const model = prepareModel({
    pages,
    sections,
    scenes,
    conditionWitnesses: CONDITION_WITNESSES,
    outcomeWitnesses: OUTCOME_WITNESSES,
  })
  const legacy = runChecks(model, { section: options.section, outcomePilot: OUTCOME_PILOT })
  const irChecks = runIrChecks(model, ir, { pages, sections, section: options.section })
  const findings = mergeFindings(legacy.findings, irChecks.findings)
  const counts = { ERROR: 0, WARN: 0, EVIDENCE_GAP: 0, INFO: 0 }
  for (const finding of findings) counts[finding.level] = (counts[finding.level] || 0) + 1
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6
  const data = dataSummary(pages, sections)
  const gaps = gapSummary(findings)
  const review = reviewItems(findings)
  const report = {
    schemaVersion: 2,
    tool: 'verify-script-consistency',
    phase: 2,
    mode,
    build: ir.provenance?.buildId || null,
    inputs: {
      ir: irPath,
      irSha256: fileSha256(irPath),
      section: options.section || null,
      scenes: scenes.size,
    },
    data,
    coverage: {
      guide: data,
      ir: {
        scenes: Object.keys(ir.scenes || {}).length,
        menus: ir.menus?.length || 0,
        menuChoices: (ir.menus || []).reduce((sum, menu) => sum + (menu.choices?.length || 0), 0),
      },
      legacy: {
        liveMenus: legacy.stats.menus.liveOccurrences,
        menuOccurrencesMatched: legacy.stats.menus.matchedOccurrences,
        menuOccurrencesUnmatched: legacy.stats.menus.unmatchedOccurrences,
        choicesMatched: legacy.stats.menus.choicesMatched,
        choicesUnmatched: legacy.stats.menus.choicesUnmatched,
        guideToScript: legacy.stats.guideToScript,
        scriptToGuide: legacy.stats.scriptToGuide,
        witnesses: legacy.stats.witnesses,
        outcomePilot: legacy.stats.outcomePilot,
        endings: legacy.stats.endings,
      },
      irChecks: irChecks.stats,
    },
    checks: {
      fanout: legacy.stats.fanout,
      feasibility: irChecks.stats.feasibility,
      outcomes: irChecks.stats.outcomes,
      refs: irChecks.stats.refs,
    },
    counts,
    gapSummary: gaps,
    review,
    limitations: limitations(irChecks, counts),
    timing: { verifyMs: Math.round(elapsedMs * 10) / 10 },
    findings,
  }

  console.log('Script consistency verifier (Phase 2, committed IR, read-only)')
  console.log(`build: ${report.build}   IR: ${path.relative(ROOT, irPath)}`)
  console.log(`scenes: ${scenes.size}   IR menus: ${ir.menus?.length || 0}`)
  console.log(
    `data: ${data.sections} sections, ${data.nodes} nodes, ${data.edges} edges, ${data.menus} menus (${data.liveMenus} live)`,
  )
  console.log(
    `live menu coverage: ${legacy.stats.menus.matchedOccurrences}/${legacy.stats.menus.liveOccurrences} occurrences; choices ${legacy.stats.menus.choicesMatched}/${legacy.stats.menus.choices}`,
  )
  console.log(
    `menu bijection: ${irChecks.stats.ir.liveAnchored} live anchors, ${irChecks.stats.ir.unanchored} IR menus without a live anchor`,
  )
  console.log(
    `rule 2 feasibility: ${irChecks.stats.feasibility.guideEdgesFeasible}/${irChecks.stats.feasibility.guideEdges} guide edges proven feasible, ${irChecks.stats.feasibility.guideEdgesInfeasible} proven impossible, ${irChecks.stats.feasibility.missingSites} missing feasible successors, ${irChecks.stats.feasibility.unsupportedSites} unsupported-state sites (${irChecks.stats.feasibility.budget} budget-limited searches)`,
  )
  console.log(
    `rule 3 outcomes: ${irChecks.stats.outcomes.signatureMatch} terminal-signature matches, ${irChecks.stats.outcomes.distinctPresentationErrors} distinct-ending errors, ${irChecks.stats.outcomes.presentationAmbiguous} ambiguous presentations, ${irChecks.stats.outcomes.gaps} unproven outcomes (${irChecks.stats.outcomes.merged} merged terminal quits + ${irChecks.stats.outcomes.retryQuitReview} retry/return quits)`,
  )
  console.log(
    `rule 3 ending witnesses: ${irChecks.stats.endingWitness.verified}/${irChecks.stats.endingWitness.edges} verified (${irChecks.stats.endingWitness.singletonVerified} singleton, ${irChecks.stats.endingWitness.match} merge match), ${irChecks.stats.endingWitness.distinctErrors} distinct errors, ${irChecks.stats.endingWitness.missing} missing, ${irChecks.stats.endingWitness.unanchoredEntries} unanchored entries, ${irChecks.stats.endingWitness.unresolved} unresolved, ${irChecks.stats.endingWitness.mismatched} mismatched`,
  )
  const distinctMerges = review.filter((item) => item.status === 'distinct-presentations-error')
  if (distinctMerges.length) {
    console.log('  merged quits with proven distinct terminal presentations:')
    for (const item of distinctMerges.slice(0, 20)) {
      console.log(
        `    ${item.sectionId || '?'} ${item.nodeId || item.nodes?.join(',') || '?'} reasons=${item.reasons.join(',') || 'none'}`,
      )
    }
  } else {
    const unprovenMerges = review.filter((item) => item.status === 'unproven')
    if (unprovenMerges.length) {
      console.log(
        `  merged quits needing manual/PR4 review (not proven): ${unprovenMerges
          .slice(0, 20)
          .map((item) => `${item.sectionId || '?'}:${item.nodeId || item.nodes?.join(',') || '?'}`)
          .join(', ')}${unprovenMerges.length > 20 ? ', ...' : ''}`,
      )
    }
  }
  console.log(
    `rule 4 refs: ${irChecks.stats.refs.conditionRefs} conditionRef, ${irChecks.stats.refs.choiceRefs} choiceRef, ${irChecks.stats.refs.downstreamGuards} partial dependencies, ${irChecks.stats.refs.cardSpecificVerified} exact choice/outcome proofs, ${irChecks.stats.refs.bypassVerified} same-arm skip bypasses`,
  )
  console.log(
    `findings: ${counts.ERROR} ERROR, ${counts.WARN} WARN, ${counts.EVIDENCE_GAP} EVIDENCE_GAP, ${counts.INFO} INFO`,
  )
  if (Object.keys(gaps).length) {
    console.log('evidence gap reasons: ' + Object.entries(gaps).map(([code, count]) => `${code}=${count}`).join(', '))
  }
  console.log(`verified in ${report.timing.verifyMs} ms`)

  printFindings(findings, 'ERROR', 40)
  printFindings(findings, 'WARN', 20)
  printFindings(findings, 'EVIDENCE_GAP', 20)
  printFindings(findings, 'INFO', 5)

  console.log(`\nresult: ${counts.ERROR ? (options.gate ? 'FAIL' : 'REPORTED ERRORS (gate deferred)') : 'PASS'}`)
  if (reportTarget) {
    fs.mkdirSync(path.dirname(reportTarget), { recursive: true })
    fs.writeFileSync(reportTarget, JSON.stringify(report, null, 2) + '\n')
    console.log(`report: ${reportTarget}`)
  }
  return options.gate && counts.ERROR ? 1 : 0
}

function runLegacyDeep(options, { ssDir, pages, sections, reportTarget }) {
  const { scenes, fileCount } = loadSsScenes(ssDir)
  if (!fileCount) {
    console.error(`No .ss files found in: ${ssDir}`)
    return 2
  }
  const model = prepareModel({
    pages,
    sections,
    scenes,
    conditionWitnesses: CONDITION_WITNESSES,
    outcomeWitnesses: OUTCOME_WITNESSES,
  })
  const legacy = runChecks(model, { section: options.section, outcomePilot: OUTCOME_PILOT })
  const counts = { ...legacy.counts }
  const data = dataSummary(pages, sections)
  const report = {
    schemaVersion: 2,
    tool: 'verify-script-consistency',
    phase: 1,
    mode: 'ss-dir',
    build: '6751983',
    inputs: { ssDir, ssFiles: fileCount, section: options.section || null },
    data,
    coverage: { legacy: legacy.stats },
    counts,
    gapSummary: gapSummary(legacy.findings),
    limitations: [
      'Legacy deep mode parses locally extracted .ss files; CI uses the committed IR mode instead.',
    ],
    findings: legacy.findings,
  }
  console.log('Script consistency verifier (legacy deep mode, local .ss)')
  console.log(`ss files: ${fileCount}   scenes parsed: ${scenes.size}`)
  console.log(
    `findings: ${counts.ERROR} ERROR, ${counts.WARN} WARN, ${counts.EVIDENCE_GAP} EVIDENCE_GAP, ${counts.INFO} INFO`,
  )
  printFindings(legacy.findings, 'ERROR', 40)
  printFindings(legacy.findings, 'WARN', 20)
  printFindings(legacy.findings, 'EVIDENCE_GAP', 20)
  console.log(`\nresult: ${counts.ERROR ? (options.gate ? 'FAIL' : 'REPORTED ERRORS (gate deferred)') : 'PASS'}`)
  if (reportTarget) {
    fs.mkdirSync(path.dirname(reportTarget), { recursive: true })
    fs.writeFileSync(reportTarget, JSON.stringify(report, null, 2) + '\n')
    console.log(`report: ${reportTarget}`)
  }
  return options.gate && counts.ERROR ? 1 : 0
}

function runTests() {
  const legacy = runFixtureSuite()
  const ir = runIrVerifierSuite()
  console.log('Script consistency verifier fixture + mutation suites')
  for (const item of legacy.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  [legacy] ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  for (const item of ir.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  [ir] ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  const passed = legacy.passed && ir.passed
  console.log(`\n${passed ? 'PASS' : 'FAIL'}: ${legacy.cases.length} legacy + ${ir.cases.length} IR/mutation cases`)
  return passed ? 0 : 1
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.error || options.help) {
    if (options.error) console.error(options.error)
    console.log(usage())
    return options.error ? 2 : 0
  }
  if (options.test) return runTests()
  try {
    return runReal(options)
  } catch (error) {
    console.error(error.stack || error.message)
    return 2
  }
}

process.exitCode = main()
