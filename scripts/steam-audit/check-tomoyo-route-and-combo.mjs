import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const keys = ['0415', '0417', '0418', '0419', '0420', '1418', '2425', '2426', '2428', '2430', '2501', '2502', '2503', '2504', '2505', '2506', '2507', '2508', '2509', '2510', '2511', '2513', '2514', '5418', '7500', '9071']
const sources = new Map()
const scenes = new Map()
for (const key of keys) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  const scene = parseScene(source, name)
  sources.set(key, source.split(/\r?\n/))
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const cfg = (key) => scenes.get(key).cfg
const line = (key, at) => sources.get(key)[at - 1].trim()
const entry = (key, label = 'Z00') => cfg(key).labels.get(label)
function node(key, at, kind) {
  const found = cfg(key).nodeAtLine.get(at)?.find((candidate) => candidate.kind === kind)
  assert.ok(found, `seen${key}.ss:${at} ${kind}`)
  return found
}
const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
const other = (condition) => condition.elseEntry ?? condition.after
function gate(key, at, ...conditions) {
  const found = node(key, at, 'if')
  assert.deepEqual(found.arms.map(({ line: at }) => line(key, at).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), conditions)
  return found
}
function reaches(key, from, to) {
  const result = traverse({ scenes }, key, from, { stopLines: new Set([to]) })
  const location = `seen${key}.ss:${cfg(key).nodes[from]?.line} → ${to}`
  assert.deepEqual(result.gaps, [], location)
  assert.equal(result.budgetExceeded, false, location)
  assert.deepEqual(result.menus, [], location)
  assert.deepEqual(result.terminals, [], location)
  assert.deepEqual(result.stopped.map(({ sceneKey, line: at }) => [sceneKey, at]), [[key, to]], location)
  return result.assignments.map(({ line: at }) => line(key, at))
}
function jumps(key, from, at, target) {
  const writes = reaches(key, from, at)
  assert.equal(node(key, at, 'jump').scene, target)
  return writes
}

// The second May 2 simulation and the May 4 scene are independently gated.
for (const index of [0, 1]) {
  jumps('2425', choice('2425', 163, index), 889, '2426')
  jumps('2426', choice('2426', 155, index), 707, '2428')
  jumps('2502', choice('2502', 144, index), 812, '2503')
  jumps('2504', choice('2504', 99, index), 341, '2505')
}
reaches('2502', choice('2502', 122, 0), 144)
jumps('2502', choice('2502', 122, 1), 812, '2503')
reaches('2503', choice('2503', 120, 0), 300)
const skipped = '＠シミュレーションしなかった'
assert.ok(reaches('2503', choice('2503', 120, 1), 583).includes(`${skipped}=1`))
for (const index of [0, 1]) {
  assert.ok(!reaches('2503', choice('2503', 300, index), 583).includes(`${skipped}=1`))
  reaches('2503', choice('2503', 583, index), 1086)
}
const may4 = gate('2503', 1086, `${skipped}==0`, `${skipped}==1`)
jumps('2503', may4.arms[0].entry, 1088, '2504')
jumps('2503', may4.arms[1].entry, 1091, '2505')

// The May 5 decision is read after the dispute. The May 6 answer is a
// separate cause of the same May 8 bad ending.
const content = '＠智代シナリオ・このままでいいと思った'
const lost = '＠智代シナリオ・野球部に負けた'
const kyou = '＠智代と杏握手した'
for (const index of [0, 1]) {
  assert.equal(jumps('2505', choice('2505', 47, index), 563, '2506').includes(`${content}=1`), index === 0)
  assert.equal(reaches('2506', choice('2506', 432, index), 558).includes(`${kyou}=1`), index === 1)
}
const afterDispute = gate('2506', 558, `${content}==1`)
jumps('2506', afterDispute.arms[0].entry, 599, '2508')
reaches('2506', other(afterDispute), 1310)
assert.ok(jumps('2506', choice('2506', 1310, 0), 1593, '2508').includes(`${lost}=1`))
assert.ok(!jumps('2506', choice('2506', 1310, 1), 1912, '2507').includes(`${lost}=1`))
jumps('2507', entry('2507'), 254, '2508')
const split = gate('2508', 37, `(${content}==0)&&(${lost}==0)`, `(${content}==1)||(${lost}==1)`)
reaches('2508', split.arms[1].entry, 350)
assert.equal(line('2508', 350), '@RETURNMENU_NOFADEOUT')
jumps('2508', split.arms[0].entry, 362, '2509')
jumps('2509', entry('2509'), 641, '2510')
jumps('2510', entry('2510'), 583, '2511')

const clearedMisae = '＠美佐枝シナリオをクリアした'
const misaeLight = '＠美佐枝の光ゲットした'
const cat = '＠２０日美佐枝の猫を見つけた'
assert.equal(node('0420', 145, 'farcall').scene, '7500')
reaches('7500', entry('7500'), 626)
for (const index of [0, 1]) assert.ok(reaches('7500', choice('7500', 626, index), 788).includes(`${cat}=1`))
const foundCat = gate('2511', 1445, `${cat}==1`, `${cat}==0`)
reaches('2511', foundCat.arms[0].entry, 1478)
jumps('2511', foundCat.arms[1].entry, 2038, '2513')
jumps('2511', choice('2511', 1478, 1), 2038, '2513')
reaches('2511', choice('2511', 1478, 0), 1647)
const completed = gate('2511', 1647, `${clearedMisae}==0`, `${clearedMisae}==1`)
assert.ok(!jumps('2511', completed.arms[0].entry, 2038, '2513').includes(`${misaeLight}=1`))
reaches('2511', completed.arms[1].entry, 1771)
const light = gate('2511', 1771, `${misaeLight}==0`)
assert.ok(jumps('2511', light.arms[0].entry, 2038, '2513').includes(`${misaeLight}=1`))
assert.ok(!jumps('2511', other(light), 2038, '2513').includes(`${misaeLight}=1`))
jumps('2513', entry('2513'), 293, '2514')
const credits = node('2514', 2660, 'farcall')
assert.equal(credits.scene, '9999')
reaches('2514', credits.succ[0], 2666)
const tomoyoClear = gate('2514', 2666, '＠智代シナリオをクリアした==0')
assert.ok(reaches('2514', tomoyoClear.arms[0].entry, 2684).includes('＠光=＠光+1'))
assert.ok(!reaches('2514', other(tomoyoClear), 2684).includes('＠光=＠光+1'))
assert.equal(line('2514', 2684), '@RETURNMENU_NOFADEOUT')

// Count actual attack macros in the initial sequence, the return kick’s
// sequence and each cameo. The calculator uses the script’s increment sizes.
const macros = fs.readFileSync(path.join(dir, '_CL_forCLANNAD.inc'), 'utf8')
const hit = '＠智代コンボヒット数'
assert.equal(line('9071', 125), `${hit} = 0`)
assert.match(macros, /^#DEFINE\s+@智代コンボ開始\s+FARCALL\(seen9071,00\)/m)
for (const [name, label, at] of [['弱', 12, 322], ['中', 13, 374], ['特Ｂ０', 17, 561]]) {
  assert.match(macros, new RegExp(`@智代コンボ${name}\\(@STR\\).*FARCALL\\(seen9071,${label}\\)`))
  reaches('9071', entry('9071', `Z${label}`), at)
  assert.equal(line('9071', at), `${hit} += 1`)
}
assert.match(macros, /@智代コンボ特Ｂ２\(@STR\).*FARCALL\(seen9071,19\)/)
assert.equal(line('9071', 619), '@智代コンボ特Ｂ０(＠智代コンボ文字列)')
const hitWrites = sources.get('9071').flatMap((source, index) => source.includes(hit) && /\+=\s*1/.test(source) ? [index + 1] : [])
assert.deepEqual(hitWrites, [322, 374, 424, 479, 561])
assert.match(macros, /@智代コンボヒット数クローズ（判定あり）\s+FARCALL\(seen9071,24\)/)
gate('9071', 703, `64 <= ${hit}`, '＠智代コンボ最高ヒット数 == 0', `＠智代コンボ最高ヒット数 < ${hit}`)
assert.equal(line('9071', 705), 'steam.set_achievement(ACH_TOMOYO_FINAL_WEAPON)')
function hits(start, end) {
  return sources.get('2511').slice(start - 1, end - 1).filter((source) => /^\s*@智代コンボ(?:弱|中|特Ｂ２)\(/.test(source)).length
}
reaches('2511', choice('2511', 742, 0), 782)
reaches('2511', choice('2511', 742, 1), 1093)
reaches('2511', node('2511', 1080, 'if').after, 1445)
assert.equal(hits(708, 742), 8)
assert.equal(hits(746, 782), 8)
assert.equal(hits(1086, 1093), 0)

const cameoGates = [
  [782, `${kyou}==1`, 833],
  [833, '＠風子と知り合った==1', 890],
  [890, '＠１７日に美佐枝にアドバイスした==1', 936],
  [936, '＠有紀寧と会った==1', 983],
  [983, '＠１５日放課後、渚と会った==1', 1026],
  [1026, '(＠智代シナリオで幸村と出会った==1)&&(＠幸村シナリオをクリアした==1)', 1079],
]
const hitCounts = cameoGates.map(([at, condition, end]) => {
  const cameo = gate('2511', at, condition)
  reaches('2511', cameo.arms[0].entry, end)
  reaches('2511', other(cameo), end)
  const count = hits(at + 1, end)
  assert.equal(count, 8)
  return count
})
assert.equal(line('2511', 987), '@智代コンボキャラスライド開始(cgAK19H)')
assert.equal(line('2511', 1080), `IF(64<=${hit}){`)
for (let flags = 0; flags < 64; flags++) {
  const count = hitCounts.reduce((total, value, bit) => flags & (1 << bit) ? total + value : total, 16)
  assert.equal(count >= 64, flags === 63)
}

const misAdvice = '＠１７日に美佐枝にアドバイスした=1'
assert.equal(line('0417', 2102), misAdvice)
reaches('0417', choice('0417', 1996, 0), 2102)
assert.equal(node('0418', 462, 'farcall').scene, '5418')
reaches('0418', choice('0418', 456, 0), 462)
assert.equal(node('0419', 388, 'farcall').scene, '5418')
assert.equal(line('5418', 318), '＠有紀寧と会った=1')
assert.equal(line('1418', 498), '＠風子と知り合った=1')
assert.equal(line('0415', 2015), '＠１５日放課後、渚と会った=1')
assert.equal(line('2426', 306), '＠智代シナリオで幸村と出会った=1')

for (const [sectionId, branches] of [
  ['tomoyo/27', [
    ['p28_box_10_0', 'p28_box_11_0'], ['p28_box_10_1', 'p28_box_14_0'],
    ['p29_box_4_1', 'p29_box_8_0'], ['p29_box_4_0', 'p29_box_5_0'],
    ['p29_box_6_1', 'p29_box_8_0'], ['p29_box_6_0', 'p29_box_9_0'],
    ['p29_box_11_0', 'p29_box_12_0'], ['p29_box_11_1', 'p29_box_13_0'],
    ['p29_box_14_0', 'p29_box_15_0'], ['p29_box_14_1', 'p29_box_20_0'],
    ['p29_box_16_0', 'p29_box_17_0'], ['p29_box_16_1', 'p29_box_20_0'],
    ['p29_box_18_0', 'p29_box_19_0'], ['p29_box_18_1', 'p29_box_20_0'],
    ['p29_box_19_0', 'p29_box_20_0'], ['p29_box_20_0', 'p29_box_21_0'],
  ]],
  ['events/30', [
    ['p30_box_3_0', 'p30_box_4_0', 'p30_box_4_1', 'p30_fuko_visit_skipped'],
    ['p30_fuko_visit_skipped', 'p30_box_6_0'],
    ['p30_box_6_0', 'p30_box_7_0', 'p30_box_7_1', 'p30_misae_prompt_skipped'],
    ['p30_misae_prompt_skipped', 'p30_box_9_0'],
    ['p30_box_9_0', 'p30_box_10_0', 'p30_box_10_1', 'p30_nap_prompt_skipped'],
    ['p30_nap_prompt_skipped', 'p30_box_11_0'],
    ['p30_box_11_0', 'p30_box_12_0', 'p30_box_12_1', 'p30_box_12_2', 'p30_old_building_prompt_skipped'],
    ['p30_old_building_prompt_skipped', 'p30_box_14_0'],
    ['p30_box_14_0', 'p30_box_15_0', 'p30_box_15_1', 'p30_nagisa_prompt_skipped'],
    ['p30_nagisa_prompt_skipped', 'p30_box_17_0'],
  ]],
]) {
  const chart = JSON.parse(fs.readFileSync(`data/sections/${sectionId}.json`, 'utf8'))
  for (const [card, ...targets] of branches) {
    assert.deepEqual(chart.edges.filter(({ from }) => from === card).map(({ to }) => to).sort(), targets.sort(), card)
  }
}

for (const [key, checks] of [
  ['2503', [[3452, 'jump (2504)'], [3457, 'jump (2505)']]],
  ['2506', [[1940, 'jump (2508)'], [5110, 'jump (2508)']]],
  ['2508', [[960, 'ReturnMenu']]],
  ['2511', [[2284, 'Kick him back'], [2607, 'a mysterious man passing by'], [2733, '64 <= intF[1123]'], [3892, 'Help'], [4825, '!intG[31]']]],
  ['2514', [[8309, 'ACH_TOMOYO'], [8315, 'ReturnMenu']]],
  ['7500', [[2044, 'Ask whether I can come again']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: Tomoyo’s optional scenes, both bad-ending paths, both light awards and all 64 cameo combinations')
