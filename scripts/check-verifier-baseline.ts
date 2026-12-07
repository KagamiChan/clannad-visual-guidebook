#!/usr/bin/env node
// Phase 2 CI guard for the guidebook verifier's baseline report.
//
// PR 2 is intentionally report-only: the committed guide still has one real
// ending ERROR until PR 4 splits it. CI must accept a *legitimate* findings exit
// (1) while still failing on invalid inputs (2), crashes, missing/stale reports,
// or an exit code that disagrees with the report's own counts.
//
//   node scripts/check-verifier-baseline.ts [reportPath]

import fs from 'node:fs'
import path from 'node:path'
import { runCli } from './verify-script-consistency.ts'
import type { FindingsReport } from './siglus/types.ts'

const reportPath = path.resolve(process.argv[2] || 'tmp/ir-consistency-report.json')
const errors: string[] = []
const check = (condition: unknown, message: string): void => {
  if (!condition) errors.push(message)
}

try {
  if (fs.existsSync(reportPath)) fs.rmSync(reportPath)
} catch (error) {
  errors.push(`cannot remove stale report: ${error instanceof Error ? error.message : String(error)}`)
}

let code: number | null = null
try {
  code = runCli(['--json', reportPath])
} catch (error) {
  errors.push(
    `verifier threw instead of returning an exit code: ${
      error instanceof Error ? error.stack || error.message : String(error)
    }`,
  )
}

if (code != null) {
  check(code === 0 || code === 1, `unexpected verifier exit code ${code}`)
  check(fs.existsSync(reportPath), `exit ${code} without writing ${reportPath}`)
  if (fs.existsSync(reportPath)) {
    let report: FindingsReport | null = null
    try {
      report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as FindingsReport
    } catch (error) {
      errors.push(`report is not parseable JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (report) {
      const counts = report.counts || {}
      const findings = Array.isArray(report.findings) ? report.findings : null
      const consistent =
        report.schemaVersion === 1 &&
        findings != null &&
        Number.isInteger(counts.error) &&
        Number.isInteger(counts.warn) &&
        Number.isInteger(counts.evidenceGap) &&
        Number.isInteger(counts.info) &&
        counts.error + counts.warn + counts.evidenceGap + counts.info === findings.length
      check(consistent, 'report does not satisfy the locked §1.5 B counts/findings contract')
      if (consistent) {
        check(code === (counts.error > 0 ? 1 : 0), `exit ${code} disagrees with counts.error=${counts.error}`)
        if (errors.length === 0) {
          console.log(
            `Phase 2 baseline accepted: ${counts.error} ERROR, ${counts.warn} WARN, ${counts.evidenceGap} EVIDENCE_GAP, ${counts.info} INFO (exit ${code}; the 0-ERROR gate lands in PR 4).`,
          )
        }
      }
    }
  }
}

if (errors.length) {
  for (const error of errors) console.error(`baseline report rejected: ${error}`)
  process.exitCode = 1
}
