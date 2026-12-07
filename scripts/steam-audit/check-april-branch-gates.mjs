import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const source = new Map()
const scenes = new Map()
for (const key of ['0421', '6418', '6421', '7500', '1004', '1005', '1006', '1008', '1428', '1009']) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, name), 'utf8')
  source.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}

const line = (key, number) => source.get(key)[number - 1].trim()
const node = (key, number, kind) => {
  const match = scenes.get(key).cfg.nodeAtLine.get(number)?.find((node) => node.kind === kind)
  assert.ok(match, `${key}:${number} ${kind}`)
  return match
}
const walk = (scene, entry, stopLines) => traverse({ scenes }, scene, entry, { stopLines: new Set(stopLines) })

// The April 21 morning flag comes from Nagisa's April 18 scene. Fuko's
// acquaintance is checked later, after the alternate mornings have rejoined.
assert.match(line('6418', 1252), /^＠１８日朋也がバスケ部だったことを知る=1$/)
assert.match(line('0421', 22), /^IF\(＠１８日朋也がバスケ部だったことを知る==1\)/)
const morningCall = node('0421', 24, 'farcall')
assert.deepEqual([morningCall.scene, morningCall.label], ['6421', 'Z00'])
const morning = node('0421', 22, 'if')
const nagisaMorning = walk('0421', morning.arms[0].entry, [104, 169])
assert.ok(nagisaMorning.stopped.some(({ sceneKey, line }) => sceneKey === '6421' && line === 104))
const commonMorning = walk('0421', morning.after, [59, 169])
assert.deepEqual(commonMorning.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [['0421', 59]])
assert.match(line('0421', 169), /^IF\(＠風子と知り合った==1\)/)
assert.match(line('0421', 171), /^FARCALL\(seen1421\)/)

// The two Misae prompts and the automatic path share the same entry label.
assert.match(line('0421', 499), /^ELSEIF\(＠また美佐枝さんの部屋に来ることにした==1\)/)
assert.match(line('0421', 503), /^IF\(\(＠有紀寧と会った==1\)&&\(＠有紀寧と話をした==1\)\)/)
assert.match(line('0421', 525), /^IF\(＠２１日昼休み智代と過ごした==1\)/)
assert.match(line('0421', 546), /^ELSEIF\(＠２１日昼休み智代と過ごした==0\)/)
assert.ok(scenes.get('7500').cfg.labels.has('Z01'))
for (const at of [519, 541, 550]) {
  const transfer = node('0421', at, 'jump')
  assert.deepEqual([transfer.scene, transfer.label], ['7500', 'Z01'])
}
const chart = JSON.parse(fs.readFileSync('data/sections/public/13.json', 'utf8'))
const outgoing = (id) => chart.edges.filter(({ from }) => from === id).map(({ to }) => to)
assert.deepEqual(outgoing('p13_box_2_0'), ['p13_box_3_0'])
assert.deepEqual(outgoing('p13_box_2_1'), ['p14_box_0_1'])
assert.deepEqual(outgoing('p14_box_13_1'), ['p14_box_14_1'])
assert.equal(chart.nodes.find(({ id }) => id === 'p14_box_14_1').jumps[0].target.nodeId, 'p26_box_0_0')

// The 24th, 26th and 28th flags are written at menu entry. The 25th
// selection requires the 24th menu, so it cannot rescue a missed 24th.
assert.match(line('1004', 289), /^＠２４日は悪戯をした=1$/)
node('1004', 292, 'menu')
assert.match(line('1005', 85), /^IF\(＠２４日は悪戯をした==0\)/)
node('1005', 107, 'return')
assert.match(line('1005', 121), /^＠２５日は悪戯をした=1$/)
assert.match(line('1006', 7), /^IF\(\(＠２４日は悪戯をした==0\)&&\(＠２５日は悪戯をした==0\)\)/)
assert.match(line('1006', 48), /^＠２６日は悪戯をした=1$/)
node('1006', 52, 'menu')
assert.match(line('1428', 3217), /^IF\(＠２６日は悪戯をした==1\)/)
node('1428', 3219, 'menu')
assert.match(line('1008', 17), /^＠２８日は悪戯をした=1$/)
node('1008', 21, 'menu')
assert.match(line('1009', 15), /^IF\(＠２８日は悪戯をした==0\)/)
assert.match(line('1009', 19), /^GOTO #SANAEPAN$/)

console.log('PASS: April 21 morning and Misae paths, and Fuko’s later prank-menu prerequisites')
