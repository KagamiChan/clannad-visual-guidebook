import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const web = path.resolve(here, '..')
const root = path.resolve(web, '..')
const editorial = JSON.parse(
  fs.readFileSync(path.join(root, 'generated/steam/editorial.json'), 'utf8'),
).entries
const fallback = JSON.parse(
  fs.readFileSync(path.join(web, 'src/locales/editorial-fallback.json'), 'utf8'),
).entries

const covered = (text) => Boolean(editorial[text] || fallback[text])
const steamNode = new Map()
for (const name of fs.readdirSync(path.join(root, 'generated/steam/ui/pages'))) {
  const page = JSON.parse(fs.readFileSync(path.join(root, 'generated/steam/ui/pages', name), 'utf8'))
  for (const [id, node] of Object.entries(page.nodes)) steamNode.set(id, node)
}

function files(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? files(path.join(directory, entry.name))
        : [path.join(directory, entry.name)],
    )
}

const missing = new Map()
function add(value, where, node, playableChoice) {
  if (typeof value !== 'string' || !value.trim() || covered(value)) return
  if (playableChoice && node && steamNode.get(node.id)?.zh) return
  if (!missing.has(value)) missing.set(value, [])
  missing.get(value).push(where)
}
for (const file of files(path.join(root, 'generated/guide/sections'))) {
  const section = JSON.parse(fs.readFileSync(file, 'utf8'))
  const relative = path.relative(root, file).replace(/\\/g, '/')
  add(section.title, relative + '#section.title')
  // Section subtitles are the manuscript's own English headline and are shown
  // verbatim as an archival subtitle, so they do not need a translation.
  for (const node of section.nodes) {
    add(node.text, relative + '#' + node.id + '.text', node, node.kind === 'option')
    for (const note of node.asideNotes || []) add(note, relative + '#' + node.id + '.aside')
    if (!node.comment) continue
    const comment = node.comment
    add(comment.title, relative + '#' + node.id + '.comment.title')
    add(comment.summary, relative + '#' + node.id + '.comment.summary')
    add(comment.caution, relative + '#' + node.id + '.comment.caution')
    add(comment.eventNote, relative + '#' + node.id + '.comment.eventNote')
    for (const token of comment.selectTokens) add(token.text, relative + '#' + node.id + '.token')
    for (const group of comment.optionGroups) {
      for (const choice of group.choices) add(choice.text, relative + '#' + node.id + '.choice')
      add(group.eventNote, relative + '#' + node.id + '.groupEventNote')
    }
  }
}

const redundant = Object.keys(fallback).filter((key) => editorial[key])
if (redundant.length) {
  console.log('Fallback keys already covered upstream (remove these):')
  for (const key of redundant) console.log('  ' + JSON.stringify(key))
}
if (missing.size) {
  console.log('Untranslated guide strings outside archival subtitles: ' + missing.size)
  for (const [text, locations] of missing)
    console.log('  ' + JSON.stringify(text.slice(0, 140)) + '  ' + locations[0])
} else {
  console.log('Locale coverage: all guide text is covered by the editorial export or fallback.')
}
if (redundant.length || missing.size) process.exitCode = 1
