// Focused, offline checks for the Formal Game Logic IR compiler. No game files
// are read: fixtures use synthetic Siglus text so CI can run `--test`.

import {
  buildSymbolTable,
  classifyEntries,
  parseInc,
} from './parse-inc.mjs'
import { parseExpression } from './parse-expr.mjs'
import { parseSceneIr } from './parse-ss-ir.mjs'
import { reduceScenes } from './reduce-ir.mjs'

function reg(scope, slot) {
  return { op: 'reg', scope, slot }
}

function lit(value) {
  return { op: 'lit', value }
}

function assign(scope, slot, expr, line = 1) {
  return { op: 'assign', line, reg: { scope, slot }, expr }
}

export function buildFixture() {
  const sys = `#DEFINE ＠flag F[0001]
#DEFINE ＠other G[0002]
#DEFINE ＠base 10
#DEFINE ＠選択 F[1089]
`
  const forClannad = `#DEFINE ＠scratch F[0500]
#DEFINE ＠風子スキル選択文字列『A』 S[0101]
#MACRO @pure(@x) $fade(@x)
#MACRO @bump(@n) ＠flag = @n
#DEFINE @addf(@n) ＠flag += @n
#MACRO @achieve(@n) if(G[0010] == 0){
  G[0010] = @n
}
`
  const scene = `; fixture
#Z00
@pure(1)
＠flag=1
＠scratch=9
＠選択=SELMSG(
  @mes_sel(00000010, ,あ),
  @mes_sel(00000020, ,い)
)
IF(＠flag==1){
  @bump(2)
  @addf(4)
}
ELSE{
  @bump(3)
}
＠選択=SELBTN(
  ＠風子スキル選択文字列『A』,
  @mes_sel(00000030, ,う)
)
IF(＠選択==0){
  GOTO #TARGET
}
IF(＠other==1){ FARCALL(seen1111,07) }
ELSE{ FARCALL(seen1111,08) }
JUMP(seen1234)
#TARGET
FARCALL(seen5678,03)
RETURN
`
  const helper = `#Z00
SWITCH(＠風子スキル選択文字列『A』)
CASE(0) ＠風子スキル選択文字列『A』+= (@mes_str(17001020, ,x) + " Lv1")
}
RETURN
`
  return {
    incFiles: [
      { name: '_CL_sys01.inc', source: sys },
      { name: '_CL_forCLANNAD.inc', source: forClannad },
    ],
    sceneFiles: [
      { name: 'seen4321.ss', source: scene },
      { name: 'seen9070.ss', source: helper },
    ],
    provenance: {
      appId: '324160',
      buildId: '6751983',
      depotId: '324163',
      scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
      includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
      tool: { name: 'export-game-logic-ir', version: 1 },
    },
  }
}

function runCase(name, fn) {
  const failures = []
  const check = (condition, message) => {
    if (!condition) failures.push(message)
  }
  const equal = (actual, expected, message) => {
    const a = JSON.stringify(actual)
    const b = JSON.stringify(expected)
    if (a !== b) failures.push(`${message} (got ${a}, want ${b})`)
  }
  try {
    fn({ check, equal })
  } catch (error) {
    failures.push(`threw: ${error.message}`)
  }
  return { name, failures }
}

export function runIrSuite({ compile, assertNoGameText }) {
  const cases = []

  cases.push(
    runCase('parse-inc symbol table and macro classification', ({ check, equal }) => {
      const fixture = buildFixture()
      const parsed = fixture.incFiles.map((file) => parseInc(file.source, file.name))
      const symbols = buildSymbolTable(parsed)
      equal(symbols.get('＠flag'), { kind: 'register', scope: 'F', slot: 1 }, 'story flag')
      equal(symbols.get('＠scratch'), { kind: 'register', scope: 'F', slot: 500 }, 'forCLANNAD alias')
      equal(symbols.get('＠選択'), { kind: 'register', scope: 'F', slot: 1089 }, 'choice var')
      equal(symbols.get('＠base'), { kind: 'constant', value: 10 }, 'constant')
      const decisions = classifyEntries(parsed)
      check(decisions.get('@pure') === false, '@pure should be presentation')
      check(decisions.get('@bump') === true, '@bump should be logic')
      check(decisions.get('@addf') === true, '@addf parametric define should be logic')
      check(decisions.get('@achieve') === true, '@achieve should be logic')
    }),
  )

  cases.push(
    runCase('expression parser precedence, registers and opaque state', ({ equal }) => {
      const fixture = buildFixture()
      const symbols = buildSymbolTable(fixture.incFiles.map((file) => parseInc(file.source, file.name)))
      equal(
        parseExpression('(＠flag==1)&&(＠other>=2)', symbols).ast,
        { op: '&&', left: { op: '==', left: reg('F', 1), right: lit(1) }, right: { op: '>=', left: reg('G', 2), right: lit(2) } },
        'boolean AST',
      )
      equal(
        parseExpression('F[0001] + 2 * 3', symbols).ast,
        { op: '+', left: reg('F', 1), right: { op: '*', left: lit(2), right: lit(3) } },
        'arithmetic precedence',
      )
      equal(parseExpression('G[＠base + 2]', symbols).ast, reg('G', 12), 'constant register index')
      equal(parseExpression('@ON', symbols).ast, lit(1), '@ON constant')
      equal(parseExpression('＠scratch', symbols).ast, reg('F', 500), 'forCLANNAD alias resolves')
      equal(parseExpression('A[1000]', symbols).ast, reg('A', 1000), 'A[] resolves')
      equal(parseExpression('＠missing', symbols).ast, { op: 'opaque', code: 'unmapped-variable' }, 'unmapped variable stays explicit')
      equal(
        parseExpression('S[0000].search(S[0001])', symbols).ast,
        { op: 'search', source: reg('S', 0), needle: reg('S', 1) },
        'string search keeps slots',
      )
      equal(
        parseExpression('S[0000].search(@mes_str(17001020, ,x))', symbols).ast,
        { op: 'search', source: reg('S', 0), needle: { op: 'mes', serial: '17001020' } },
        'search keeps message serial',
      )
      equal(
        parseExpression('＠風子スキル選択文字列『A』.search(@mes_str(17001020, ,x))', symbols).ast,
        { op: 'search', source: reg('S', 101), needle: { op: 'mes', serial: '17001020' } },
        'named string search keeps serial',
      )
      equal(parseExpression('namae("x")', symbols).ast, { op: 'external', code: 'player-name' }, 'player-name input is typed')
    }),
  )

  cases.push(
    runCase('scene IR: menus, serials, macros, jumps and labels', ({ check }) => {
      const fixture = buildFixture()
      const parsedIncs = fixture.incFiles.map((file) => parseInc(file.source, file.name))
      const symbols = buildSymbolTable(parsedIncs)
      const decisions = classifyEntries(parsedIncs)
      const macroEntries = new Map()
      for (const file of parsedIncs) {
        for (const entry of file.entries) {
          if (entry.kind !== 'macro' && !entry.params) continue
          macroEntries.set(entry.name, entry)
        }
      }
      const macros = {
        expand(name, argsText) {
          if (decisions.get(name) !== true) return null
          const entry = macroEntries.get(name)
          if (!entry) return null
          const args = (argsText || '').split(',').map((value) => value.trim())
          let body = entry.body
          ;(entry.params || []).forEach((param, index) => {
            body = body.split(param).join(args[index] ?? '')
          })
          return body
        },
      }
      const serialByRegister = new Map([['S[101]', '17001020']])
      const ir = parseSceneIr(fixture.sceneFiles[0].source, 'seen4321.ss', {
        symbols,
        macros,
        serialByRegister,
      })
      check(ir.menus.length === 2, 'two menus')
      if (ir.menus.length === 2) {
        check(ir.menus[0].kind === 'SELMSG', 'first menu SELMSG')
        check(JSON.stringify(ir.menus[0].serials) === JSON.stringify(['00000010', '00000020']), 'SELMSG serial order')
        check(ir.menus[1].kind === 'SELBTN', 'second menu SELBTN')
        check(JSON.stringify(ir.menus[1].serials) === JSON.stringify(['17001020', '00000030']), 'SELBTN order with variable serial')
        check(ir.menus[1].choices[0].serialEvidence === 'variable', 'variable serial evidence')
      }
      const reduced = reduceScenes({ s: ir.body }).s
      const flat = []
      const walk = (body) => {
        for (const node of body) {
          flat.push(node)
          if (node.op === 'if') {
            for (const arm of node.arms) walk(arm.body)
            if (node.elseBody) walk(node.elseBody)
          }
        }
      }
      walk(reduced)
      check(flat.some((node) => node.op === 'assign' && node.reg.slot === 1), 'logic macro expanded')
      check(!flat.some((node) => node.reg && node.reg.slot === 500), 'unread scratch write dropped')
      check(flat.some((node) => node.op === 'goto' && node.label === 'TARGET'), 'goto retained')
      check(flat.some((node) => node.op === 'label' && node.name === 'TARGET'), 'goto target retained')
      check(flat.some((node) => node.op === 'label' && node.name === 'Z00'), 'FARCALL entry label retained')
      check(flat.some((node) => node.op === 'jump' && node.scene === '1234'), 'jump retained')
      check(flat.some((node) => node.op === 'farcall' && node.scene === '5678' && node.z === 3), 'farcall retained')
      const inlineGuard = reduced.find((node) => node.op === 'if' && node.line === 24)
      check(Boolean(inlineGuard), 'inline IF retained as a guard')
      if (inlineGuard) {
        check(
          inlineGuard.arms[0].body.some((node) => node.op === 'farcall' && node.scene === '1111' && node.z === 7),
          'inline IF edge stays under its guard',
        )
        check(
          inlineGuard.elseBody?.some((node) => node.op === 'farcall' && node.scene === '1111' && node.z === 8),
          'inline ELSE edge stays under its else',
        )
        check(!reduced.some((node) => node.op === 'farcall' && node.scene === '1111'), 'inline edge is not hoisted')
      }
    }),
  )

  cases.push(
    runCase('global dead-write elimination across scenes', ({ check }) => {
      const bodies = {
        a: [
          assign('F', 2, lit(1), 10),
          assign('F', 3, lit(1), 11),
          assign('G', 2, lit(1), 12),
        ],
        b: [
          { op: 'if', line: 20, arms: [{ line: 20, cond: { op: '==', left: reg('F', 2), right: lit(1) }, body: [assign('G', 3, lit(1), 21)] }], elseBody: null },
          { op: 'if', line: 30, arms: [{ line: 30, cond: { op: '==', left: reg('F', 9), right: lit(1) }, body: [] }], elseBody: null },
          { op: 'goto', line: 40, label: 'USED' },
          { op: 'label', line: 41, name: 'USED' },
          { op: 'label', line: 42, name: 'UNUSED' },
          { op: 'label', line: 43, name: 'Z02' },
        ],
      }
      const reduced = reduceScenes(bodies)
      const flat = []
      const walk = (body) => {
        for (const node of body) {
          flat.push(node)
          if (node.op === 'if') for (const arm of node.arms) walk(arm.body)
        }
      }
      walk(reduced.a)
      walk(reduced.b)
      check(flat.some((node) => node.op === 'assign' && node.reg.slot === 2), 'cross-scene F read keeps write')
      check(!flat.some((node) => node.op === 'assign' && node.reg.scope === 'F' && node.reg.slot === 3), 'unread F write dropped')
      check(flat.some((node) => node.op === 'assign' && node.reg.scope === 'G'), 'G writes are roots')
      check(!flat.some((node) => node.op === 'if' && node.line === 30), 'empty guard collapsed')
      check(flat.some((node) => node.op === 'label' && node.name === 'USED'), 'used label kept')
      check(!flat.some((node) => node.op === 'label' && node.name === 'UNUSED'), 'unused label dropped')
      check(flat.some((node) => node.op === 'label' && node.name === 'Z02'), 'Z entry label kept')
    }),
  )

  cases.push(
    runCase('nested braces: }else{ belongs to the outer IF', ({ check }) => {
      const sys = '#DEFINE ＠a F[0001]\n#DEFINE ＠b F[0002]\n'
      const symbols = buildSymbolTable([parseInc(sys, '_CL_sys01.inc')])
      const source = `IF(＠a==1){
  IF(＠b==1){
    ＠a=2
  }
  }else{
  ＠b=2
}
RETURN
`
      const ir = parseSceneIr(source, 'seen2222.ss', { symbols, macros: { expand: () => null } })
      const outer = ir.body.find((node) => node.op === 'if')
      check(Boolean(outer), 'outer IF retained')
      if (outer) {
        const inner = outer.arms[0].body.find((node) => node.op === 'if')
        check(Boolean(inner), 'inner IF under outer arm')
        check(inner?.elseBody == null, 'inner IF has no else')
        check(
          outer.elseBody?.some((node) => node.op === 'assign' && node.reg.slot === 2),
          'else body belongs to the outer IF',
        )
      }
      const tail = ir.body[ir.body.length - 1]
      check(tail?.op === 'return', 'RETURN stays outside the outer IF')
    }),
  )

  cases.push(
    runCase('while loops and case-insensitive labels', ({ check }) => {
      const sys = '#DEFINE ＠flag F[0001]\n'
      const parsed = parseInc(sys, '_CL_sys01.inc')
      const symbols = buildSymbolTable([parsed])
      const source = `while(1){
  IF(＠flag==1){ break }
  ＠flag+=1
}
GOSUB #Target
#target
RETURN
`
      const ir = parseSceneIr(source, 'seen1111.ss', { symbols, macros: { expand: () => null } })
      const whileNode = ir.body.find((node) => node.op === 'while')
      check(Boolean(whileNode), 'while node retained')
      if (whileNode) {
        const hasBreak = (body) =>
          body.some(
            (node) =>
              node.op === 'break' ||
              (node.op === 'if' && node.arms.some((arm) => hasBreak(arm.body))),
          )
        check(hasBreak(whileNode.body), 'inline break inside while')
        check(whileNode.body.some((node) => node.op === 'if'), 'guard inside while')
      }
      const gosub = ir.body.find((node) => node.op === 'gosub')
      const label = ir.body.find((node) => node.op === 'label')
      check(gosub?.label === 'TARGET', 'gosub label upper-cased')
      check(label?.name === 'TARGET', 'label upper-cased')
      const reduced = reduceScenes({ s: [{ op: 'while', line: 1, cond: lit(1), body: [] }] })
      check(reduced.s.some((node) => node.op === 'while'), 'empty while is not erased')
    }),
  )

  cases.push(
    runCase('outcome-only narration keeps flags and distinct terminal cues', ({ check, equal }) => {
      const sys = `#DEFINE ＠gate F[0001]
#DEFINE ＠roleA F[0002]
#DEFINE ＠roleB F[0003]
`
      const scene = `#Z00
IF(＠gate==1){
  ＠roleA=1
}
ELSE{
  ＠roleB=1
}
IF(＠roleA==1){
  @mes(20000020, ,a)@RET
  @mes(20000021, ,b)@RET
  @BC00(000,CGNG15)
}
ELSEIF(＠roleB==1){
  @KOTOMI_EPILOGUE
  @BC00(000,CGSH20)
  front.object[@OBJ_EF_BASE + 000].create_movie(SZZC, 0, 0, 0, ready_only = 1)
  FARCALL(seen9999,00)
}
RETURN
`
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [{ name: 'seen2222.ss', source: scene }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
          tool: { name: 'export-game-logic-ir', version: 1 },
        },
      }
      const ir = compile(fixture)
      assertNoGameText(ir)
      const body = ir.scenes['2222'].body
      const flat = []
      const walk = (nodes) => {
        for (const node of nodes) {
          flat.push(node)
          if (node.op === 'if') {
            for (const arm of node.arms) walk(arm.body)
            if (node.elseBody) walk(node.elseBody)
          } else if (node.op === 'switch') {
            for (const item of node.cases) walk(item.body)
          } else if (node.op === 'while') {
            walk(node.body)
          }
        }
      }
      walk(body)
      const writes = (slot) =>
        flat.filter((node) => node.op === 'assign' && node.reg.scope === 'F' && node.reg.slot === slot)
      check(writes(2).length === 1, 'role A write survives narration-only branches')
      check(writes(3).length === 1, 'role B write survives narration-only branches')
      const terminal = flat.find((node) => node.op === 'return')
      equal(terminal?.line, 19, 'both arms share one RETURN')
      const guard = flat.find((node) => node.op === 'if' && node.line === 8)
      check(Boolean(guard), 'outcome guard survives')
      if (!guard) return
      equal(guard.arms.length, 2, 'two outcome arms')
      const armA = guard.arms[0].body
      const armB = guard.arms[1].body
      const armASpan = armA.find((node) => node.op === 'narrative' && node.firstSerial)
      equal(
        armASpan && {
          line: armASpan.line,
          endLine: armASpan.endLine,
          firstSerial: armASpan.firstSerial,
          lastSerial: armASpan.lastSerial,
          count: armASpan.count,
        },
        { line: 9, endLine: 10, firstSerial: '20000020', lastSerial: '20000021', count: 2 },
        'consecutive message serials collapse to a compact span',
      )
      const cueLines = (arm) =>
        arm
          .filter((node) => node.op === 'narrative' && node.cue)
          .map((node) => `${node.line}:${node.cue}`)
      equal(cueLines(armA), ['11:cg'], 'arm A keeps its distinct CG presentation')
      equal(
        cueLines(armB),
        ['14:epilogue', '15:cg', '16:movie', '17:credits'],
        'arm B keeps a distinct movie/epilogue/CG/credits terminal sequence',
      )
      check(
        armB.some((node) => node.op === 'farcall' && node.scene === '9999' && node.z === 0),
        'credits call stays as a structured farcall',
      )
    }),
  )

  cases.push(
    runCase('background staging keeps evening guards and caller writes live', ({ check, equal }) => {
      const sys = `#DEFINE ＠evening F[0100]
`
      const scene = `#Z00
IF(＠evening==0){
  @HAIKEI=(BG010)
  @BC00(000)
}
ELSEIF(＠evening==1){
  @HAIKEI=(bg010)
  @BC00(000)
}
IF(＠evening==2){
  @HAIKEI=(BG010Y)
}
@BG(BG010,20)
RETURN
`
      const caller = `#Z00
＠evening=2
RETURN
`
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [
          { name: 'seen0444.ss', source: scene },
          { name: 'seen1111.ss', source: caller },
        ],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
          tool: { name: 'export-game-logic-ir', version: 1 },
        },
      }
      const ir = compile(fixture)
      assertNoGameText(ir)
      const body = ir.scenes['0444'].body
      const flat = []
      const walk = (nodes) => {
        for (const node of nodes) {
          flat.push(node)
          if (node.op === 'if') {
            for (const arm of node.arms) walk(arm.body)
            if (node.elseBody) walk(node.elseBody)
          } else if (node.op === 'switch') {
            for (const item of node.cases) walk(item.body)
          } else if (node.op === 'while') {
            walk(node.body)
          }
        }
      }
      walk(body)
      const guards = flat.filter((node) => node.op === 'if')
      equal(
        guards.map((node) => node.line),
        [2, 10],
        'both evening guards survive their presentation-only arms',
      )
      const firstGuard = guards[0]
      const secondGuard = guards[1]
      equal(
        firstGuard?.arms.map((arm) => arm.line),
        [2, 6],
        'evening guard keeps ordered arms',
      )
      const staging = (arm) => arm.body.filter((node) => node.op === 'staging')
      const armA = staging(firstGuard.arms[0])
      const armB = staging(firstGuard.arms[1])
      equal(armA.length, 1, 'first arm keeps one background observation')
      equal(armB.length, 1, 'second arm keeps one background observation')
      equal(armA[0]?.line, 3, 'BG010 stays at its source line')
      equal(armB[0]?.line, 7, 'bg010 stays at its source line')
      check(/^a[0-9a-f]{16}$/.test(armA[0]?.asset || ''), 'asset ID is opaque and stable-shaped')
      equal(armA[0]?.asset, armB[0]?.asset, 'case-insensitive background names are equivalent')
      equal(armA[0]?.kind, 'background', 'background staging is tagged')
      const odd = staging(secondGuard.arms[0])
      equal(odd[0]?.line, 11, 'BG010Y stays at its source line')
      check(odd[0]?.asset !== armA[0]?.asset, 'BG010Y is a different background asset')
      const topLevel = flat.filter((node) => node.op === 'staging' && node.line === 13)
      equal(topLevel.length, 1, '@BG is captured as a staging observation')
      equal(topLevel[0]?.asset, armA[0]?.asset, '@BG and @HAIKEI share the same asset ID')
      const callerBody = []
      const walkCaller = (nodes) => {
        for (const node of nodes) {
          callerBody.push(node)
          if (node.op === 'if') {
            for (const arm of node.arms) walkCaller(arm.body)
            if (node.elseBody) walkCaller(node.elseBody)
          }
        }
      }
      walkCaller(ir.scenes['1111'].body)
      check(
        callerBody.some(
          (node) => node.op === 'assign' && node.reg.scope === 'F' && node.reg.slot === 100,
        ),
        'caller write stays live because the evening guard reads it',
      )
    }),
  )

  cases.push(
    runCase('narrative spans preserve exact line-to-serial mapping across erased lines', ({ check, equal }) => {
      const scene = `#Z00
@mes(30000000, ,a)@RET
@BC00(000)
@KOE(30000001,000)
@mes(30000002, ,b)@RET
@mes(30000003, ,c)@RET
RETURN
`
      const fixture = {
        incFiles: [],
        sceneFiles: [{ name: 'seen3333.ss', source: scene }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [],
          tool: { name: 'export-game-logic-ir', version: 1 },
        },
      }
      const ir = compile(fixture)
      assertNoGameText(ir)
      const narratives = ir.scenes['3333'].body.filter((node) => node.op === 'narrative')
      equal(narratives.length, 2, 'erased lines split the span')
      equal(
        narratives.map((node) => ({
          line: node.line,
          endLine: node.endLine,
          serial: node.serial,
          firstSerial: node.firstSerial,
          lastSerial: node.lastSerial,
          count: node.count,
        })),
        [
          {
            line: 2,
            endLine: 2,
            serial: '30000000',
            firstSerial: undefined,
            lastSerial: undefined,
            count: undefined,
          },
          {
            line: 5,
            endLine: 6,
            serial: undefined,
            firstSerial: '30000002',
            lastSerial: '30000003',
            count: 2,
          },
        ],
        'each span maps line + index to its serial',
      )
      check(
        narratives[0]?.line + 0 === 2 && narratives[0]?.serial === '30000000',
        'line 2 maps to serial 30000000',
      )
      check(
        narratives[1]?.line + 0 === 5 &&
          narratives[1]?.firstSerial === '30000002' &&
          narratives[1]?.lastSerial === '30000003',
        'lines 5-6 map to serials 30000002-30000003',
      )
    }),
  )

  cases.push(
    runCase('deterministic export with no game text', ({ check }) => {
      const fixture = buildFixture()
      const first = compile(fixture)
      const second = compile(fixture)
      const firstJson = JSON.stringify(first, null, 2)
      const secondJson = JSON.stringify(second, null, 2)
      check(firstJson === secondJson, 'two compiles are byte-identical')
      check(!/[^\x20-\x7E\s]/.test(firstJson), 'export is ASCII-only')
      assertNoGameText(first)
      check(first.stats.menus === 2, 'menu count')
      check(first.stats.unknown['unmapped-variable'] === undefined, 'no unmapped variables in fixture')
      check(first.scenes['4321'].body.some((node) => node.op === 'menu'), 'menu survives reduction')
    }),
  )

  return { cases, passed: cases.every((item) => item.failures.length === 0) }
}
