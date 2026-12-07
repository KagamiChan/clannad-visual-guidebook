// Focused, offline checks for the Formal Game Logic IR compiler. No game files
// are read: fixtures use synthetic Siglus text so CI can run `--test`.
//
// The fixture suite exercises the internal parser/reducer and the committed
// tuple contract: expression/statement tuples, menu index, register resolution
// across includes, narrative coalescing, events, FOR lowering and explicit
// opaque boundaries. Schema shape is validated with Ajv against
// `data/provenance/game-logic-ir.schema.json`; cross-record/layout checks stay
// in the exporter (`checkIrDomain`, `checkSerializedIr`).

import crypto from 'node:crypto'
import fs from 'node:fs'
import {
  buildSymbolTable,
  classifyEntries,
  parseInc,
} from './parse-inc.ts'
import { parseExpression } from './parse-expr.ts'
import { parseSceneIr } from './parse-ss-ir.ts'
import { reduceScenes } from './reduce-ir.ts'
import {
  DEFAULT_IR,
  DEFAULT_SCHEMA,
  loadSchema,
  validateIrAgainstSchema,
} from './schema-validate.ts'
import type {
  CompileInput,
  ExprAst,
  FixtureCase,
  FixtureContext,
  IrSuiteOptions,
  IrSuiteResult,
  LogicBody,
  LogicFlowNode,
  LogicLabelNode,
  LogicNode,
  LogicWhileNode,
  MenuKind,
  RawIrBody,
  RawIrDocument,
  RawIrIf,
  RawIrOpaque,
  RawIrStatement,
  RegisterExpr,
  SchemaDocument,
} from './types.ts'

function reg(scope: string, slot: number): RegisterExpr {
  return { op: 'reg', scope, slot }
}

function lit(value: number): ExprAst {
  return { op: 'lit', value }
}

function assign(scope: string, slot: number, expr: ExprAst, line = 1): LogicNode {
  return { op: 'assign', line, reg: { scope, slot }, assignOp: '=', expr }
}

function walkTuples(
  body: RawIrBody,
  visit?: (statement: RawIrStatement) => void,
): RawIrStatement[] {
  const all: RawIrStatement[] = []
  const walk = (nodes: RawIrBody): void => {
    for (const statement of nodes) {
      all.push(statement)
      visit?.(statement)
      if (statement[0] === 'if') {
        for (const arm of statement[2]) walk(arm[2])
        if (statement[3]) walk(statement[3])
      } else if (statement[0] === 'switch') {
        for (const item of statement[3]) walk(item[1])
        if (statement[4]) walk(statement[4])
      } else if (statement[0] === 'while') {
        walk(statement[3])
      }
    }
  }
  walk(body)
  return all
}

function digest(serials: number[]): string {
  return crypto.createHash('sha256').update(serials.join(',')).digest('hex').slice(0, 8)
}

export function buildFixture(): CompileInput {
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
      includes: [
        { file: '_CL_sys01.inc', sha256: '1'.repeat(64) },
        { file: '_CL_forCLANNAD.inc', sha256: '2'.repeat(64) },
      ],
    },
  }
}

function runCase(name: string, fn: (context: FixtureContext) => void): FixtureCase {
  const failures: string[] = []
  const check = (condition: unknown, message: string): void => {
    if (!condition) failures.push(message)
  }
  const equal = (actual: unknown, expected: unknown, message: string): void => {
    const a = JSON.stringify(actual)
    const b = JSON.stringify(expected)
    if (a !== b) failures.push(`${message} (got ${a}, want ${b})`)
  }
  try {
    fn({ check, equal })
  } catch (error) {
    failures.push(`threw: ${error instanceof Error ? error.message : String(error)}`)
  }
  return { name, failures }
}

export async function runIrSuite({
  compile,
  assertNoGameText,
  checkIrDomain,
  serializeIr,
  checkSerializedIr,
}: IrSuiteOptions): Promise<IrSuiteResult> {
  const cases: FixtureCase[] = []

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
      equal(parseExpression('namae("x")', symbols).ast, { op: 'external', code: 'player-name' }, 'player-name input is typed')
    }),
  )

  cases.push(
    runCase('scene tuples: menus, serials, macros, jumps and labels', ({ check, equal }) => {
      const fixture = buildFixture()
      const ir = compile(fixture)
      const body = ir.scenes['4321']
      const flat = walkTuples(body)
      equal(ir.menus.length, 2, 'two menu index entries')
      equal(ir.menus.map((menu) => menu.kind), ['SELMSG', 'SELBTN'], 'menu kinds')
      equal(ir.menus[0].serials, [10, 20], 'SELMSG serial order')
      equal(ir.menus[1].serials, [17001020, 30], 'SELBTN order with variable serial')
      check(flat.some((statement) => statement[0] === 'assign' && statement[2] === 'F1'), 'logic macro expanded')
      check(!flat.some((statement) => statement[0] === 'assign' && statement[2] === 'F500'), 'unread scratch write dropped')
      check(flat.some((statement) => statement[0] === 'goto' && statement[2] === 'TARGET'), 'goto retained')
      check(flat.some((statement) => statement[0] === 'label' && statement[2] === 'TARGET'), 'goto target retained')
      check(flat.some((statement) => statement[0] === 'label' && statement[2] === 'Z00'), 'FARCALL entry label retained')
      check(flat.some((statement) => statement[0] === 'jump' && statement[2] === '1234' && statement[3] === 0), 'jump retained with entry 0')
      check(flat.some((statement) => statement[0] === 'farcall' && statement[2] === '5678' && statement[3] === 3), 'farcall retained')
      const inlineGuard = flat.find(
        (statement) => statement[0] === 'if' && statement[1] === 24,
      ) as RawIrIf | undefined
      check(Boolean(inlineGuard), 'inline IF retained as a guard')
      if (inlineGuard) {
        check(
          inlineGuard[2][0][2].some((statement) => statement[0] === 'farcall' && statement[2] === '1111' && statement[3] === 7),
          'inline IF edge stays under its guard',
        )
        check(
          inlineGuard[3]?.some((statement) => statement[0] === 'farcall' && statement[2] === '1111' && statement[3] === 8),
          'inline ELSE edge stays under its else',
        )
        check(!body.some((statement) => statement[0] === 'farcall' && statement[2] === '1111'), 'inline edge is not hoisted')
      }
    }),
  )

  cases.push(
    runCase('global dead-write elimination across scenes', ({ check }) => {
      const bodies: Record<string, LogicBody> = {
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
      const flat: LogicNode[] = []
      const walk = (body: LogicBody): void => {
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
    runCase('opaque reads keep prior writes live across token/key forms', ({ check }) => {
      const reduced = reduceScenes({
        s: [
          assign('F', 1, lit(1), 10),
          assign('F', 2, lit(2), 11),
          { op: 'opaque', line: 12, target: 'input-wait', reads: ['F1'], writes: [] },
        ],
      })
      check(
        reduced.s.some((node) => node.op === 'assign' && node.reg.scope === 'F' && node.reg.slot === 1),
        'opaque read token F1 keeps the F[1] write live',
      )
      check(
        !reduced.s.some((node) => node.op === 'assign' && node.reg.scope === 'F' && node.reg.slot === 2),
        'unread F[2] write is still removed',
      )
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
    runCase('while, FOR lowering and case-insensitive labels', ({ check }) => {
      const sys = '#DEFINE ＠flag F[0001]\n#DEFINE ＠i F[0002]\n'
      const parsed = parseInc(sys, '_CL_sys01.inc')
      const symbols = buildSymbolTable([parsed])
      const source = `while(1){
  IF(＠flag==1){ break }
  ＠flag+=1
}
FOR(＠i=0,＠i<3,＠i+=1){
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
        const hasBreak = (body: LogicBody): boolean =>
          body.some(
            (node) =>
              node.op === 'break' ||
              (node.op === 'if' && node.arms.some((arm) => hasBreak(arm.body))),
          )
        check(hasBreak(whileNode.body), 'inline break inside while')
        check(whileNode.body.some((node) => node.op === 'if'), 'guard inside while')
      }
      const forInit = ir.body.find((node) => node.op === 'assign' && node.reg.slot === 2)
      check(Boolean(forInit), 'FOR initializer kept as an assignment')
      const forLoop = ir.body.find((node) => node.op === 'while' && node.line === 5) as LogicWhileNode | undefined
      check(Boolean(forLoop), 'FOR lowered to WHILE')
      if (forLoop) {
        check(
          forLoop.body.some((node) => node.op === 'assign' && node.reg.slot === 2 && node.assignOp === '+='),
          'FOR step appended to the loop body',
        )
      }
      const gosub = ir.body.find((node) => node.op === 'gosub') as LogicFlowNode | undefined
      const label = ir.body.find((node) => node.op === 'label') as LogicLabelNode | undefined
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
        },
      }
      const ir = compile(fixture)
      const body = ir.scenes['2222']
      const flat = walkTuples(body)
      const writes = (slot: number): RawIrStatement[] =>
        flat.filter((statement) => statement[0] === 'assign' && statement[2] === `F${slot}`)
      check(writes(2).length === 1, 'role A write survives narration-only branches')
      check(writes(3).length === 1, 'role B write survives narration-only branches')
      const terminal = flat.find((statement) => statement[0] === 'return')
      equal(terminal?.[1], 19, 'both arms share one RETURN')
      const guard = flat.find(
        (statement) => statement[0] === 'if' && statement[1] === 8,
      ) as RawIrIf | undefined
      check(Boolean(guard), 'outcome guard survives')
      if (!guard) return
      equal(guard[2].length, 2, 'two outcome arms')
      const armA = guard[2][0][2]
      const armB = guard[2][1][2]
      const armASpan = armA.find((statement) => statement[0] === 'nar')
      equal(
        armASpan && {
          line: armASpan[1],
          endLine: armASpan[2],
          firstSerial: armASpan[3],
          lastSerial: armASpan[4],
          count: armASpan[5],
        },
        { line: 9, endLine: 10, firstSerial: 20000020, lastSerial: 20000021, count: 2 },
        'consecutive message serials collapse to a compact span',
      )
      const cueTargets = (arm: RawIrBody): string[] =>
        arm
          .filter((statement) => statement[0] === 'opaque')
          .map((statement) => `${statement[1]}:${statement[2]}`)
      equal(cueTargets(armA), [], 'pure @BC CG visuals are erased, not boundaries')
      equal(
        cueTargets(armB),
        ['14:epilogue', '16:movie', '17:credits'],
        'arm B keeps its named closing sequence without a pure CG boundary',
      )
      check(
        armB.some((statement) => statement[0] === 'farcall' && statement[2] === '9999' && statement[3] === 0),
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
        },
      }
      const ir = compile(fixture)
      const body = ir.scenes['0444']
      const flat = walkTuples(body)
      const guards = flat.filter((statement) => statement[0] === 'if')
      equal(guards.map((statement) => statement[1]), [2, 10], 'both evening guards survive their presentation-only arms')
      const firstGuard = guards[0] as RawIrIf | undefined
      const secondGuard = guards[1] as RawIrIf | undefined
      equal(firstGuard?.[2].map((arm) => arm[0]), [2, 6], 'evening guard keeps ordered arms')
      const backgrounds = (arm: RawIrBody): RawIrStatement[] =>
        arm.filter((statement) => statement[0] === 'bg')
      const armA = backgrounds(firstGuard?.[2][0]?.[2] ?? [])
      const armB = backgrounds(firstGuard?.[2][1]?.[2] ?? [])
      equal(armA.length, 1, 'first arm keeps one background observation')
      equal(armB.length, 1, 'second arm keeps one background observation')
      equal(armA[0]?.[1], 3, 'BG010 stays at its source line')
      equal(armB[0]?.[1], 7, 'bg010 stays at its source line')
      check(/^[0-9a-f]{8}$/.test(String(armA[0]?.[2] ?? '')), 'asset ID is opaque and stable-shaped')
      equal(armA[0]?.[2], armB[0]?.[2], 'case-insensitive background names are equivalent')
      const odd = backgrounds(secondGuard?.[2][0]?.[2] ?? [])
      equal(odd[0]?.[1], 11, 'BG010Y stays at its source line')
      check(odd[0]?.[2] !== armA[0]?.[2], 'BG010Y is a different background asset')
      const topLevel = flat.filter((statement) => statement[0] === 'bg' && statement[1] === 13)
      equal(topLevel.length, 1, '@BG is captured as a background observation')
      equal(topLevel[0]?.[2], armA[0]?.[2], '@BG and @HAIKEI share the same asset ID')
      const callerBody = walkTuples(ir.scenes['1111'])
      check(
        callerBody.some((statement) => statement[0] === 'assign' && statement[2] === 'F100'),
        'caller write stays live because the evening guard reads it',
      )
    }),
  )

  cases.push(
    runCase('nar coalescing crosses erased presentation and post-reduction gaps', ({ check, equal }) => {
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
        },
      }
      const ir = compile(fixture)
      const narratives = ir.scenes['3333'].filter((statement) => statement[0] === 'nar')
      check(!walkTuples(ir.scenes['3333']).some((statement) => statement[0] === 'opaque'), 'pure @BC00 is erased')
      equal(narratives.length, 1, 'erased presentation does not split a narrative span')
      equal(
        narratives[0] && {
          line: narratives[0][1],
          endLine: narratives[0][2],
          firstSerial: narratives[0][3],
          lastSerial: narratives[0][4],
          count: narratives[0][5],
        },
        { line: 2, endLine: 6, firstSerial: 30000000, lastSerial: 30000003, count: 3 },
        'one span keeps the full line range and serial count',
      )
      equal(narratives[0]?.[6], digest([30000000, 30000002, 30000003]), 'serial digest matches the tuple list')

      const reduced = reduceScenes({
        s: [
          { op: 'nar', line: 1, endLine: 1, serials: [1] },
          assign('F', 9, lit(1), 2),
          { op: 'nar', line: 3, endLine: 4, serials: [3, 4] },
        ],
      })
      equal(
        reduced.s.map((node) => node.op),
        ['nar'],
        'dead write between narrative spans is removed and the spans coalesce',
      )
      equal(reduced.s[0]?.op === 'nar' ? reduced.s[0].serials : null, [1, 3, 4], 'post-reduction serial list is complete')
    }),
  )

  cases.push(
    runCase('events, FOR lowering and explicit opaque boundaries', ({ check, equal }) => {
      const sys = `#DEFINE ＠i F[0001]
#DEFINE ＠flag F[0002]
#DEFINE ＠target F[0003]
#MACRO @アチーブメント(@no) G[0101] = 1
#MACRO @風子スキルマスター(@STR) FARCALL(seen9070,01)
`
      const scene = `#Z00
@アチーブメント(021)
@風子スキルマスター(@mes_str(04001980, ,x))
FOR(＠i=0,＠i<2,＠i+=1){
  ＠flag+=1
}
JUMP(＠target)
L[0012] = GOSUB(K[0000]) #GSP
RETURN
`
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [{ name: 'seen4444.ss', source: scene }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
        },
      }
      const ir = compile(fixture)
      const flat = walkTuples(ir.scenes['4444'])
      const events = flat.filter((statement) => statement[0] === 'event')
      equal(events, [
        ['event', 2, 'achievement', 21],
        ['event', 3, 'fuko_master', null],
      ], 'achievement and fuko events keep their ids')
      check(flat.some((statement) => statement[0] === 'farcall' && statement[2] === '9070' && statement[3] === 1), 'fuko event keeps its scene call')
      check(flat.some((statement) => statement[0] === 'while' && statement[1] === 4), 'FOR lowered to WHILE')
      check(flat.some((statement) => statement[0] === 'opaque' && statement[2] === 'dynamic-jump'), 'dynamic JUMP is explicit opaque')
      const gosub = flat.find(
        (statement) => statement[0] === 'opaque' && statement[2] === 'dynamic-gosub',
      ) as RawIrOpaque | undefined
      check(Boolean(gosub), 'dynamic GOSUB is explicit opaque')
      equal(gosub?.[3]?.reads, ['K0'], 'dynamic GOSUB reads are preserved')
      equal(gosub?.[3]?.writes, ['L12'], 'dynamic GOSUB write is preserved')
    }),
  )

  cases.push(
    runCase('minigame loops and input dialogs stay explicit without erasing control', ({ check, equal }) => {
      const sys = `#DEFINE ＠i A[0005]
#DEFINE ＠result F[1140]
#MACRO @プレイデータ＿セーブ(@RESULT) ＠result = 2
`
      const scene = `#Z00
FOR(＠i=0,＠i<3,＠i+=1){
  front.object[@OBJ_CHAR_BASE + 000].rotate_z_eve.wait
}
while(1){
  IF(input.decide.on_down == 1 || 1 == script.check_skip){ break }
  front.object[@OBJ_CHAR_BASE + 000].rotate_z_eve.wait_key
  input.next
}
@プレイデータ＿セーブ(＠result)
RETURN
`
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [{ name: 'seen0001.ss', source: scene }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
        },
      }
      const ir = compile(fixture)
      const flat = walkTuples(ir.scenes['0001'])
      check(flat.some((statement) => statement[0] === 'opaque' && statement[2] === 'animation-loop'), 'FOR animation loop has an explicit boundary')
      check(flat.some((statement) => statement[0] === 'opaque' && statement[2] === 'interaction-loop'), 'input-polling loop has an explicit boundary')
      check(flat.some((statement) => statement[0] === 'opaque' && statement[2] === 'input-wait'), 'wait_key is an explicit input wait')
      const dialog = flat.find(
        (statement) => statement[0] === 'opaque' && statement[2] === 'interactive-dialog',
      ) as RawIrOpaque | undefined
      check(Boolean(dialog), 'save dialog is an explicit interaction boundary')
      equal(dialog?.[3]?.writes, ['F1140'], 'dialog result write is truthful')
      check(flat.some((statement) => statement[0] === 'while' && statement[1] === 2), 'FOR control is preserved')
      check(flat.some((statement) => statement[0] === 'while' && statement[1] === 5), 'WHILE control is preserved')
      check(flat.some((statement) => statement[0] === 'break'), 'loop break is preserved')
    }),
  )

  cases.push(
    runCase('brace-less IF bodies keep exactly one statement in control ancestry', ({ check, equal }) => {
      const sys = '#DEFINE ＠a F[0001]\n#DEFINE ＠b G[0002]\n'
      const symbols = buildSymbolTable([parseInc(sys, '_CL_sys01.inc')])
      const source = `#Z00
IF(＠a==1)\t＠a=2
＠b=3
IF(＠a==2)
\t＠a=4
＠b=5
RETURN
`
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [{ name: 'seen0002.ss', source }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
        },
      }
      const tupleIr = compile(fixture)
      const tuples = tupleIr.scenes['0002']
      const firstIf = tuples.find(
        (statement) => statement[0] === 'if' && statement[1] === 2,
      ) as RawIrIf | undefined
      check(Boolean(firstIf), 'same-line brace-less IF retained')
      equal(firstIf?.[2][0][2], [['assign', 2, 'F1', '=', 2]], 'same-line body is the only arm statement')
      const secondIf = tuples.find(
        (statement) => statement[0] === 'if' && statement[1] === 4,
      ) as RawIrIf | undefined
      check(Boolean(secondIf), 'next-line brace-less IF retained')
      equal(secondIf?.[2][0][2], [['assign', 5, 'F1', '=', 4]], 'next-line body is the only arm statement')
      check(tuples.some((statement) => statement[0] === 'assign' && statement[1] === 3 && statement[2] === 'G2'), 'following statement stays in the enclosing block')
      check(tuples.some((statement) => statement[0] === 'assign' && statement[1] === 6 && statement[2] === 'G2'), 'second following statement stays in the enclosing block')
      check(tuples[tuples.length - 1][0] === 'return' && tuples[tuples.length - 1][1] === 7, 'RETURN is not nested by a brace-less body')

      const internal = parseSceneIr(source, 'seen0002.ss', { symbols, macros: { expand: () => null } })
      equal(internal.body.map((node) => `${node.op}:${node.line}`), ['label:1', 'if:2', 'assign:3', 'if:4', 'assign:6', 'return:7'], 'internal control ancestry is flat')
    }),
  )

  cases.push(
    runCase('macro/define ancestry and alias lvalues are preserved', ({ check }) => {
      const sys = `#DEFINE ＠flag G[0001]
#DEFINE ＠guard G[0002]
#DEFINE @setflag(@n) ＠flag = @n
#DEFINE @setbare ＠flag = 9
#DEFINE @color F[0110]
#DEFINE @answer 42
#DEFINE @setcolor @color = 1
#DEFINE @setanswer @answer = 1
#DEFINE @propertyset @color.x = 1
#MACRO @inner(@n) @setflag(@n)
#MACRO @outer(@n) @inner(@n)
#MACRO @outerbare @setbare
#MACRO @colorset @color = 1
#MACRO @setcolor_via @setcolor
#MACRO @colordraw $tone(@color)
`
      const parsed = parseInc(sys, '_CL_sys01.inc')
      const decisions = classifyEntries([parsed])
      check(decisions.get('@setflag') === true, 'logic-bearing define is classified logic')
      check(decisions.get('@inner') === true, 'macro calling the define inherits logic')
      check(decisions.get('@outer') === true, 'recursive macro ancestry inherits logic')
      check(decisions.get('@outerbare') === true, 'bare logic-define call inherits logic')
      check(decisions.get('@colorset') === true, 'macro assignment through an alias is logic')
      check(decisions.get('@setcolor') === true, 'executable define assignment through an alias is logic')
      check(decisions.get('@setcolor_via') === true, 'macro calling the executable define inherits logic')
      check(decisions.get('@setanswer') === false, 'assignment to an integer constant is not a register lvalue')
      check(decisions.get('@propertyset') === false, 'property write is not a register lvalue')
      check(decisions.get('@colordraw') === false, 'drawing with an alias remains presentation')
      const fixture = {
        incFiles: [{ name: '_CL_sys01.inc', source: sys }],
        sceneFiles: [{
          name: 'seen0003.ss',
          source: '#Z00\n@outer(7)\n@outerbare\n@setcolor_via\n@colordraw\nIF(@color==1){ ＠guard=1 }\nRETURN\n',
        }],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
        },
      }
      const ir = compile(fixture)
      const flat = walkTuples(ir.scenes['0003'])
      check(
        flat.some((statement) => statement[0] === 'assign' && statement[2] === 'G1' && statement[4] === 7),
        'macro -> define ancestry expands to the real assignment',
      )
      check(
        flat.some((statement) => statement[0] === 'assign' && statement[2] === 'G1' && statement[4] === 9),
        'bare macro -> define ancestry expands to the real assignment',
      )
      const aliasWrites = flat.filter((statement) => statement[0] === 'assign' && statement[2] === 'F110')
      check(aliasWrites.length === 1, 'alias assignment expands to one real F110 write')
      check(
        flat.some(
          (statement) =>
            statement[0] === 'if' &&
            JSON.stringify(statement[2][0][1]) === JSON.stringify(['==', 'F110', 1]),
        ),
        'later guard reads the alias target so the write stays live',
      )
      check(
        flat.some((statement) => statement[0] === 'assign' && statement[2] === 'G2' && statement[4] === 1),
        'live alias assignment keeps the observed effect',
      )
    }),
  )

  cases.push(
    runCase('menu tuples enforce the implicit F1089 destination', ({ check, equal }) => {
      const positive = compile(buildFixture())
      equal(positive.menus.length, 2, 'menus targeting ＠選択 (F1089) compile')
      equal(positive.menus[0].serials, [10, 20], 'menu serials stay intact')

      const makeFixture = (lhs: string): CompileInput => ({
        incFiles: [
          {
            name: '_CL_sys01.inc',
            source: '#DEFINE ＠選択 F[1089]\n#DEFINE ＠other F[0002]\n',
          },
        ],
        sceneFiles: [
          {
            name: 'seen0004.ss',
            source: `#Z00\n${lhs}SELMSG(\n  @mes_sel(00000010, ,a),\n  @mes_sel(00000020, ,b)\n)\nRETURN\n`,
          },
        ],
        provenance: {
          appId: '324160',
          buildId: '6751983',
          depotId: '324163',
          scenePck: { file: 'SceneZH.pck', sha256: '0'.repeat(64) },
          includes: [{ file: '_CL_sys01.inc', sha256: '1'.repeat(64) }],
        },
      })

      for (const [label, lhs] of [
        ['different destination', '＠other='],
        ['missing destination', ''],
      ]) {
        let error: unknown = null
        try {
          compile(makeFixture(lhs))
        } catch (thrown) {
          error = thrown
        }
        check(
          error instanceof Error && /unsupported menu destination/.test(error.message),
          `${label} is rejected explicitly`,
        )
      }
    }),
  )

  cases.push(
    runCase('deterministic one-line-per-scene serialization', ({ check, equal }) => {
      const fixture = buildFixture()
      const first = compile(fixture)
      const second = compile(fixture)
      const firstJson = serializeIr(first)
      const secondJson = serializeIr(second)
      check(firstJson === secondJson, 'two compiles are byte-identical')
      check(!/[^\x20-\x7E\s]/.test(firstJson), 'export is ASCII-only')
      assertNoGameText(first)
      equal(Object.keys(first), ['schemaVersion', 'provenance', 'menus', 'scenes'], 'exact top-level keys')
      equal(checkIrDomain(first), [], 'domain self-check passes')
      equal(checkSerializedIr(firstJson, first), [], 'one-line scene serialization self-check passes')
      equal(first.menus.length, 2, 'menu count')
      check(
        firstJson.split('\n').filter((line) => /^ {4}"[0-9]{4}": \[/.test(line)).length === Object.keys(first.scenes).length,
        'each scene occupies exactly one compact line',
      )
    }),
  )

  cases.push(
    runCase('JSON Schema validation and negative mutations', ({ check, equal }) => {
      const schema = loadSchema()
      check(schema.$schema?.includes('2020-12'), 'schema declares draft 2020-12')
      const valid = compile(buildFixture())
      equal(validateIrAgainstSchema(valid, schema), { valid: true, errors: [] }, 'fixture validates against the schema')

      type MutableIr = RawIrDocument & { $schema?: string; stats?: unknown }
      const mutations: Array<[string, (ir: MutableIr) => void]> = [
        ['schemaVersion', (ir) => { ir.schemaVersion = 2 as unknown as 1 }],
        ['schema pointer', (ir) => { ir.$schema = 'https://json-schema.org/draft/2020-12/schema' }],
        ['extra top-level key', (ir) => { ir.stats = {} }],
        ['string menu serial', (ir) => { ir.menus[0]!.serials[0] = '10' as unknown as number }],
        ['bad menu kind', (ir) => { ir.menus[0]!.kind = 'SELFOO' as unknown as MenuKind }],
        ['bad scene id', (ir) => { ir.scenes['44'] = ir.scenes['4321']!; delete ir.scenes['4321'] }],
        ['bad register token', (ir) => { ir.scenes['4321']!.push(['assign', 1, 'F-1', '=', 0]) }],
        ['bad assign op', (ir) => { ir.scenes['4321']!.push(['assign', 1, 'F1', '*=', 0] as unknown as RawIrStatement) }],
        ['extra tuple element', (ir) => { ir.scenes['4321']!.push(['return', 1, 'extra'] as unknown as RawIrStatement) }],
        ['uppercase unknown reason', (ir) => { ir.scenes['4321']!.push(['assign', 1, 'F1', '=', ['unknown', 'BAD']]) }],
        ['bad nar digest', (ir) => { ir.scenes['4321']!.push(['nar', 1, 1, 1, 1, 1, 'XYZ']) }],
        ['opaque extra property', (ir) => { ir.scenes['4321']!.push(['opaque', 1, 'cg', { reads: [], writes: [], text: 'x' }] as unknown as RawIrStatement) }],
        ['missing provenance', (ir) => { delete (ir as Partial<RawIrDocument>).provenance }],
        ['bad provenance field', (ir) => { (ir.provenance as unknown as Record<string, unknown>).tool = 'x' }],
      ]
      for (const [name, mutate] of mutations) {
        const clone = JSON.parse(JSON.stringify(valid)) as MutableIr
        mutate(clone)
        const result = validateIrAgainstSchema(clone, schema)
        check(!result.valid, `schema rejects mutation: ${name}`)
      }

      if (fs.existsSync(DEFAULT_IR)) {
        const snapshotText = fs.readFileSync(DEFAULT_IR, 'utf8')
        const snapshot = JSON.parse(snapshotText) as RawIrDocument
        const result = validateIrAgainstSchema(snapshot, schema)
        check(result.valid, `committed snapshot validates: ${result.errors.slice(0, 3).join('; ')}`)
        equal(checkIrDomain(snapshot), [], 'committed snapshot passes domain self-check')
        equal(checkSerializedIr(snapshotText, snapshot), [], 'committed snapshot keeps one line per scene')
      }
    }),
  )

  cases.push(
    runCase('committed schema is self-contained and path-stable', ({ check, equal }) => {
      check(fs.existsSync(DEFAULT_SCHEMA), 'schema file exists')
      const schema: SchemaDocument = loadSchema()
      check(schema.$id?.endsWith('/game-logic-ir.schema.json'), 'schema has a stable id')
      check(!('$schema' in (JSON.parse(fs.readFileSync(DEFAULT_IR, 'utf8')) as object)), 'snapshot has no schema pointer')
      equal(schema.properties?.schemaVersion?.const, 1, 'schema locks schemaVersion 1')
    }),
  )

  const passed = cases.every((item) => item.failures.length === 0)
  return { cases, passed }
}
