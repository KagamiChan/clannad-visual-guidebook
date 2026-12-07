#!/usr/bin/env node
// Read-only static verifier for CLANNAD guidebook <-> Siglus script consistency.
//
//   CLANNAD_SS_DIR=<extracted Build 6751983 directory> node scripts/verify-script-consistency.mjs
//   node scripts/verify-script-consistency.mjs --test
//
// Phase 1. No writes to data/, guidebook/, CI or scripts/validate.mjs.

import fs from 'node:fs'
import path from 'node:path'
import { parseScene } from './siglus/parse-ss.mjs'
import { buildCfg } from './siglus/build-cfg.mjs'
import { inventoryScriptMenus, prepareModel, runChecks } from './siglus/verify.mjs'
import { CONDITION_WITNESSES, OUTCOME_WITNESSES, OUTCOME_PILOT } from './siglus/witnesses.mjs'
import { runFixtureSuite } from './siglus/fixtures.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')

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

function loadGuide() {
  const pages = fs
    .readdirSync(path.join(DATA, 'menus', 'pages'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson(path.join(DATA, 'menus', 'pages', name)))
    .sort((a, b) => a.page - b.page)
  const sections = walkJson(path.join(DATA, 'sections'))
    .map(readJson)
    .sort((a, b) => String(a.sectionId).localeCompare(String(b.sectionId)))
  return { pages, sections }
}

function loadScenes(ssDir) {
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
    ssDir: process.env.CLANNAD_SS_DIR || null,
    section: null,
    json: null,
    test: false,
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
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--ss-dir') {
      const value = requireValue('--ss-dir')
      if (value == null) break
      options.ssDir = value
    } else if (arg.startsWith('--ss-dir=')) {
      const value = arg.slice('--ss-dir='.length)
      if (!value) options.error = '--ss-dir requires a value'
      else options.ssDir = value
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
    '  node scripts/verify-script-consistency.mjs [--ss-dir <dir>] [--section <route/page>] [--json <file>]',
    '  node scripts/verify-script-consistency.mjs --test',
    '',
    'Environment:',
    '  CLANNAD_SS_DIR  directory containing the extracted Build 6751983 .ss files',
    '',
    'Exit codes:',
    '  0  no ERRORs (WARN/EVIDENCE_GAP may be present)',
    '  1  one or more proven ERRORs, or fixture failure',
    '  2  invalid arguments or unreadable/missing .ss directory',
  ].join('\n')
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
    if (finding.count != null) parts.push(`count=${finding.count}`)
    if (finding.reason) parts.push(`reason=${finding.reason}`)
    console.log('  ' + parts.join(' '))
    if (finding.sites) {
      for (const site of finding.sites.slice(0, limit)) {
        console.log('    site ' + JSON.stringify(site))
      }
    }
  }
  if (list.length > limit) console.log(`  ... ${list.length - limit} more`)
}

function runReal(options) {
  if (!options.ssDir) {
    console.error('Missing .ss directory. Set CLANNAD_SS_DIR or pass --ss-dir.')
    console.error(usage())
    return 2
  }
  const ssDir = path.resolve(options.ssDir)
  if (!fs.existsSync(ssDir) || !fs.statSync(ssDir).isDirectory()) {
    console.error(`.ss directory is not readable: ${ssDir}`)
    return 2
  }
  const { pages, sections } = loadGuide()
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
  const { scenes, fileCount } = loadScenes(ssDir)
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
  const result = runChecks(model, {
    section: options.section,
    outcomePilot: OUTCOME_PILOT,
  })
  const data = dataSummary(pages, sections)
  const scriptMenuInventory = options.section ? null : inventoryScriptMenus(model)

  const report = {
    schemaVersion: 1,
    tool: 'verify-script-consistency',
    phase: 1,
    build: '6751983',
    mode: 'real',
    inputs: {
      ssDir,
      ssFiles: fileCount,
      section: options.section || null,
    },
    data,
    ...(scriptMenuInventory ? { scriptMenuInventory } : {}),
    coverage: {
      scenesParsed: scenes.size,
      liveMenus: result.stats.menus.liveOccurrences,
      liveScriptMenuIds: result.stats.menus.scriptMenuIds,
      menuOccurrencesMatched: result.stats.menus.matchedOccurrences,
      menuOccurrencesUnmatched: result.stats.menus.unmatchedOccurrences,
      choices: result.stats.menus.choices,
      choicesMatched: result.stats.menus.choicesMatched,
      choicesDynamic: result.stats.menus.choicesDynamic,
      choicesUnmatched: result.stats.menus.choicesUnmatched,
      variants: result.stats.menus.variants,
      variantsMatched: result.stats.menus.variantsMatched,
      variantsUnmatched: result.stats.menus.variantsUnmatched,
    },
    checks: {
      fanout: result.stats.fanout,
      guideToScript: result.stats.guideToScript,
      scriptToGuide: result.stats.scriptToGuide,
      witnesses: result.stats.witnesses,
      outcomePilot: result.stats.outcomePilot,
      endings: result.stats.endings,
    },
    counts: result.counts,
    findings: result.findings,
  }

  console.log('Script consistency verifier (Phase 1, read-only)')
  console.log(`build: 6751983   ss files: ${fileCount}   scenes parsed: ${scenes.size}`)
  console.log(
    `data: ${data.sections} sections, ${data.nodes} nodes, ${data.edges} edges, ${data.menus} menus (${data.liveMenus} live)`,
  )
  console.log(
    `live menu coverage: ${result.stats.menus.matchedOccurrences}/${result.stats.menus.liveOccurrences} occurrences across ${result.stats.menus.scriptMenuIds} scriptMenuIds`,
  )
  if (scriptMenuInventory) {
    const { parsed, directlyMapped, mappedByVariant, withoutWitness } = scriptMenuInventory
    console.log(`script menu sites: ${parsed} total, ${directlyMapped} direct, ${mappedByVariant} variant, ${withoutWitness.length} without a guide witness`)
  }
  console.log(
    `choices: ${result.stats.menus.choicesMatched}/${result.stats.menus.choices} matched (${result.stats.menus.choicesDynamic} dynamic), ${result.stats.menus.choicesUnmatched} unmatched`,
  )
  console.log(
    `variants: ${result.stats.menus.variantsMatched}/${result.stats.menus.variants} matched`,
  )
  console.log(
    `fan-out: ${result.stats.fanout.applicable - result.stats.fanout.failed}/${result.stats.fanout.applicable} choices direct children`,
  )
  console.log(
    `guide->script edges: ${result.stats.guideToScript.matched}/${result.stats.guideToScript.applicable} matched, ${result.stats.guideToScript.unreachable} unreachable, ${result.stats.guideToScript.gaps} evidence gaps`,
  )
  console.log(
    `script->guide successors: ${result.stats.scriptToGuide.matched}/${result.stats.scriptToGuide.applicable} matched, ${result.stats.scriptToGuide.missingEdges} missing, ${result.stats.scriptToGuide.retries} retry mismatches, ${result.stats.scriptToGuide.blocked} blocked, ${result.stats.scriptToGuide.gaps} evidence gaps`,
  )
  console.log(
    `condition witnesses: ${result.stats.witnesses.matched}/${result.stats.witnesses.branches} branches matched (${result.stats.witnesses.conditions} witnesses, ${result.stats.witnesses.missing} missing, ${result.stats.witnesses.gaps} evidence gaps)`,
  )
  console.log(
    `P47 outcome pilot: ${result.stats.outcomePilot.matched}/${result.stats.outcomePilot.branches} branches verified (${result.stats.outcomePilot.mismatched} mismatched, ${result.stats.outcomePilot.gaps} evidence gaps)`,
  )
  console.log(
    `endings: ${result.stats.endings.compatible} compatible merges, ${result.stats.endings.incompatible} incompatible, ${result.stats.endings.gaps} gaps, ${result.stats.endings.duplicateWarnings} duplicate warnings (${result.stats.endings.quitNodes} terminal quits)`,
  )
  console.log(
    `findings: ${result.counts.ERROR} ERROR, ${result.counts.WARN} WARN, ${result.counts.EVIDENCE_GAP} EVIDENCE_GAP, ${result.counts.INFO} INFO`,
  )
  const gapSummary = {}
  for (const item of result.findings) {
    if (item.level !== 'EVIDENCE_GAP') continue
    gapSummary[item.code] = (gapSummary[item.code] || 0) + 1
  }
  const gapEntries = Object.entries(gapSummary).sort((a, b) => b[1] - a[1])
  report.gapSummary = Object.fromEntries(gapEntries)
  if (gapEntries.length) {
    console.log('evidence gap reasons: ' + gapEntries.map(([code, count]) => `${code}=${count}`).join(', '))
  }

  printFindings(result.findings, 'ERROR', 40)
  printFindings(result.findings, 'WARN', 20)
  printFindings(result.findings, 'EVIDENCE_GAP', 20)
  printFindings(result.findings, 'INFO', 10)

  console.log(`\nresult: ${result.counts.ERROR ? 'FAIL' : 'PASS'}`)
  if (reportTarget) {
    fs.mkdirSync(path.dirname(reportTarget), { recursive: true })
    fs.writeFileSync(reportTarget, JSON.stringify(report, null, 2) + '\n')
    console.log(`report: ${reportTarget}`)
  }
  return result.counts.ERROR ? 1 : 0
}

function runTests() {
  const suite = runFixtureSuite()
  console.log('Script consistency verifier fixture suite')
  for (const item of suite.cases) {
    console.log(`  ${item.failures.length ? 'FAIL' : 'PASS'}  ${item.name}`)
    for (const failure of item.failures) console.log(`        ${failure}`)
  }
  console.log(`\n${suite.passed ? 'PASS' : 'FAIL'}: ${suite.cases.length} fixture cases`)
  return suite.passed ? 0 : 1
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.error || options.help) {
    if (options.error) console.error(options.error)
    console.log(usage())
    return options.error ? 2 : 0
  }
  if (options.test) return runTests()
  return runReal(options)
}

process.exitCode = main()
