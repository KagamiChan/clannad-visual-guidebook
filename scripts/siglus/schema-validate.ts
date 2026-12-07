// Standard JSON Schema validation for the committed IR snapshot and the
// compiler fixtures. Ajv is a direct devDependency; the exporter itself stays
// standalone and only performs domain-specific cross-record/layout checks.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import type { SchemaDocument } from './types.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
export const DEFAULT_SCHEMA = path.join(REPO_ROOT, 'data', 'provenance', 'game-logic-ir.schema.json')
export const DEFAULT_IR = path.join(REPO_ROOT, 'data', 'provenance', 'game-logic-ir.json')

export function loadSchema(schemaPath = DEFAULT_SCHEMA): SchemaDocument {
  return JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as SchemaDocument
}

export function createValidator(schema: object = loadSchema()) {
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  const validate = ajv.compile(schema)
  return {
    validate(data: unknown) {
      const valid = validate(data)
      return {
        valid,
        errors: valid
          ? []
          : (validate.errors || []).map(
              (error: { instancePath?: string; message?: string }) =>
                `${error.instancePath || '$'} ${error.message}`,
            ),
      }
    },
  }
}

export function validateIrAgainstSchema(ir: unknown, schema: object = loadSchema()): {
  valid: boolean
  errors: string[]
} {
  return createValidator(schema).validate(ir)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const irPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_IR
  const schemaPath = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_SCHEMA
  const result = validateIrAgainstSchema(JSON.parse(fs.readFileSync(irPath, 'utf8')), loadSchema(schemaPath))
  if (!result.valid) {
    console.error(`${irPath} does not match ${schemaPath}`)
    for (const error of result.errors) console.error(`  ${error}`)
    process.exitCode = 1
  } else {
    console.log(`${irPath} matches ${schemaPath}`)
  }
}
