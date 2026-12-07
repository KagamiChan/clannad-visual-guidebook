// Focused, read-only parser for the decompiled Siglus `.ss` subset used by the
// guidebook verifier.
//
// Design notes:
// - The parser never retains Japanese/Chinese source text. Every maximal
//   non-ASCII run is replaced by a stable ASCII token (`__J0__`, `__J1__`, ...)
//   before parsing. This preserves variable identity (all Siglus globals use a
//   full-width `＠` prefix followed by non-ASCII characters) while guaranteeing
//   that reports cannot leak game text.
// - Block comments are blanked out (line count preserved) so commented-out
//   menus and control flow are ignored. Line comments (`;`, `//`) are skipped
//   when they begin a line.
// - Only the constructs needed to witness menus, structured branches, scene
//   transitions and distinguishing assignments are recognized. Everything else
//   is parsed as an effect statement. Unresolved jumps/labels are surfaced by
//   the CFG builder as evidence gaps rather than silently dropped.

const MENU_RE = /^\s*(?:(.*?)\s*=\s*)?(SELMSG|SELBTN|SEL)\s*\(/
const LABEL_RE = /^\s*#([A-Za-z_][A-Za-z0-9_]*)/
const IF_RE = /^\s*(?:@@?IF|if)\s*\(/i
const ELSEIF_RE = /^\s*ELSEIF\s*\(/i
const ELSE_RE = /^\s*else\b/i
const CLOSE_RE = /^\s*\}/
const GOTO_RE = /^\s*goto\s+(#[A-Za-z_][A-Za-z0-9_]*)/i
const GOSUB_RE = /^\s*gosub\b.*?(#[A-Za-z_][A-Za-z0-9_]*)\s*$/i
const JUMP_RE = /^\s*jump\s*\(\s*"?seen(\d+)"?\s*(?:,\s*(\d+))?\s*\)/i
const JUMP_ANY_RE = /^\s*jump\s*\(\s*(.+?)\s*\)/i
const FARCALL_RE = /^\s*farcall\s*\(\s*"?seen(\d+)"?\s*(?:,\s*(\d+))?\s*\)/i
const FARCALL_ANY_RE = /^\s*farcall\s*\(\s*(.+?)\s*\)/i
const RETURN_RE = /^\s*return\b/i
const TITLE_MENU_RE = /^\s*@?RETURNMENU(?:_NOFADEOUT)?\b/i
const SWITCH_RE = /^\s*switch\s*\(/i
const CASE_RE = /^\s*case\s*\(/i
const BREAK_RE = /^\s*break\b/i

const DIRECTIVES = new Set(['DEFINE', 'INCLUDE', 'CALL', 'FUNC'])

function stripBlockComments(source) {
  let out = ''
  let inBlock = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inBlock) {
      if (ch === '*' && source[i + 1] === '/') {
        out += '  '
        i++
        inBlock = false
      } else {
        out += ch === '\n' ? '\n' : ' '
      }
      continue
    }
    if (ch === '/' && source[i + 1] === '*') {
      out += '  '
      i++
      inBlock = true
      continue
    }
    out += ch
  }
  return out
}

function makeRedactor() {
  const tokens = new Map()
  return (source) =>
    source.replace(/[^\p{ASCII}]+/gu, (run) => {
      let token = tokens.get(run)
      if (!token) {
        token = `__J${tokens.size}__`
        tokens.set(run, token)
      }
      return token
    })
}

function isSkippable(line) {
  const trimmed = line.trim()
  return !trimmed || trimmed.startsWith(';') || trimmed.startsWith('//')
}

function nextCodeLine(lines, start) {
  for (let i = start; i < lines.length; i++) {
    if (!isSkippable(lines[i])) return lines[i]
  }
  return null
}

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return starts
}

function lineAt(starts, offset) {
  let lo = 0
  let hi = starts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return hi + 1 // 1-based
}

function findMatching(text, openIndex, openChar, closeChar) {
  let depth = 0
  let quote = ''
  let escaped = false
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function splitTopLevel(body, starts, baseOffset) {
  const args = []
  let value = ''
  let depth = 0
  let quote = ''
  let escaped = false
  let argOffset = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      value += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      value += ch
      continue
    }
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      args.push({ text: value, offset: argOffset })
      value = ''
      argOffset = i + 1
      continue
    }
    value += ch
  }
  if (value.trim()) args.push({ text: value, offset: argOffset })
  return args.map((arg) => {
    const leading = arg.text.length - arg.text.trimStart().length
    return {
      text: arg.text.trim(),
      line: lineAt(starts, baseOffset + arg.offset + leading),
    }
  })
}

function normalizeSerial(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  return digits ? digits.padStart(8, '0') : null
}

function parseMenu(body, starts, bodyOffset, lineNo, type, varName, closeIndex) {
  const args = splitTopLevel(body, starts, bodyOffset)
  const entries = args.map((arg, index) => {
    const mesSel = arg.text.match(/@mes_sel\s*\(\s*(\d+)/)
    const mesStr = mesSel ? null : arg.text.match(/@mes_str\s*\(\s*(\d+)/)
    const serialMatch = mesSel || mesStr
    return {
      index,
      line: arg.line,
      serial: serialMatch ? normalizeSerial(serialMatch[1]) : null,
      serialKind: mesSel ? 'mes_sel' : mesStr ? 'mes_str' : null,
      dynamic: !serialMatch,
    }
  })
  return {
    menu: {
      kind: 'menu',
      type,
      line: lineNo,
      endLine: lineAt(starts, closeIndex),
      var: varName ? varName.trim() : null,
      entries,
      open: false,
    },
    endLine: lineAt(starts, closeIndex),
  }
}

function parseCondition(line) {
  const open = line.indexOf('(')
  if (open < 0) return null
  const close = findMatching(line, open, '(', ')')
  if (close < 0) return null
  return { text: line.slice(open + 1, close), closeIndex: close }
}

function parseBlockOpen(line, closeIndex) {
  const rest = line.slice(closeIndex + 1).trim()
  if (!rest) return { opens: true, inline: null }
  if (rest.startsWith('{')) {
    const inner = rest.slice(1).trim()
    if (!inner) return { opens: true, inline: null }
    if (inner.endsWith('}')) {
      return { opens: false, inline: inner.slice(0, -1).trim() }
    }
  }
  // Treat an unrecognized suffix as part of a normal structured block.
  return { opens: rest.includes('{'), inline: null }
}

function assignmentOf(line) {
  const m = line.match(
    /^\s*(__J\d+__|[A-Za-z_$][A-Za-z0-9_$]*(?:\[[^\]]*\])?)\s*([+-]?=)\s*([^=].*)$/,
  )
  if (!m) return null
  const [, variable, operator, operand] = m
  const rhs = operand.split(/;|\/\//, 1)[0].trim()
  if (!rhs || /^(=|~=)/.test(rhs)) return null
  const numeric = rhs.match(/^(-?\d+)\s*$/)
  if (numeric) {
    const op = { '=': 'set', '+=': 'add', '-=': 'sub' }[operator]
    return { var: variable, op, value: Number(numeric[1]) }
  }
  const delta = rhs.match(
    /^(__J\d+__|[A-Za-z_$][A-Za-z0-9_$]*(?:\[[^\]]*\])?)\s*([+-])\s*(\d+)\s*$/,
  )
  if (operator === '=' && delta?.[1] === variable) {
    return { var: variable, op: delta[2] === '+' ? 'add' : 'sub', value: Number(delta[3]) }
  }
  return { var: variable, op: 'expr', value: null }
}

function parseInlineBody(text, lineNo) {
  const items = []
  const trimmed = text.trim()
  if (!trimmed) return items
  // Inline bodies in Build 6751983 are single statements. Keep the parser
  // conservative: split only on top-level semicolons, never inside calls.
  for (const part of trimmed.split(';')) {
    const statement = part.trim()
    if (!statement) continue
    const parsed = parseStatement(statement, lineNo)
    if (parsed) items.push(parsed)
  }
  return items
}

function parseStatement(line, lineNo) {
  if (!line.trim()) return null
  let m = line.match(GOTO_RE)
  if (m) return { kind: 'goto', line: lineNo, label: normalizeLabel(m[1]) }
  m = line.match(GOSUB_RE)
  if (m) return { kind: 'gosub', line: lineNo, label: normalizeLabel(m[1]) }
  m = line.match(JUMP_RE)
  if (m)
    return {
      kind: 'jump',
      line: lineNo,
      scene: m[1].padStart(4, '0'),
      label: m[2] == null ? null : `Z${m[2].padStart(2, '0')}`,
    }
  m = line.match(JUMP_ANY_RE)
  if (m)
    return {
      kind: 'jump',
      line: lineNo,
      scene: null,
      expr: m[1],
      unknown: { reason: 'unresolved-jump-target' },
    }
  m = line.match(FARCALL_RE)
  if (m)
    return {
      kind: 'farcall',
      line: lineNo,
      scene: m[1].padStart(4, '0'),
      label: m[2] != null ? `Z${String(m[2]).padStart(2, '0')}` : 'Z00',
    }
  m = line.match(FARCALL_ANY_RE)
  if (m)
    return {
      kind: 'farcall',
      line: lineNo,
      scene: null,
      expr: m[1],
      label: 'Z00',
      unknown: { reason: 'unresolved-farcall-target' },
    }
  if (TITLE_MENU_RE.test(line)) return { kind: 'title-menu', line: lineNo }
  if (RETURN_RE.test(line)) return { kind: 'return', line: lineNo }
  if (BREAK_RE.test(line)) return { kind: 'break', line: lineNo }
  const embedded = /\b(?:JUMP|FARCALL|GOSUB)\s*\(/i.test(line) || /\bGOTO\s+#/i.test(line)
  return {
    kind: 'effect',
    line: lineNo,
    assignment: assignmentOf(line),
    unknown: embedded ? { reason: 'embedded-control-flow' } : undefined,
  }
}

function normalizeLabel(label) {
  return String(label || '').replace(/^#/, '')
}

export function parseScene(source, name) {
  const cleaned = stripBlockComments(String(source || '').replace(/^\uFEFF/, ''))
  const redacted = makeRedactor()(cleaned)
  const starts = lineStarts(redacted)
  const lines = redacted.split(/\r?\n/)
  const text = redacted

  const root = { kind: 'block', body: [] }
  const stack = [{ type: 'root', node: root, body: root.body }]
  const menus = []

  const currentBody = () => stack[stack.length - 1].body
  const push = (item) => currentBody().push(item)

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNo = i + 1
    if (isSkippable(line)) continue
    const trimmed = line.trim()

    // Menu calls can span many lines; consume through their closing paren.
    const menuMatch = line.match(MENU_RE)
    if (menuMatch) {
      const keywordIndex = line.indexOf(menuMatch[2])
      const openIndex = starts[i] + line.indexOf('(', keywordIndex)
      const closeIndex = findMatching(text, openIndex, '(', ')')
      if (closeIndex < 0) {
        menus.push({
          kind: 'menu',
          type: menuMatch[2],
          line: lineNo,
          endLine: lineNo,
          var: menuMatch[1] ? menuMatch[1].trim() : null,
          entries: [],
          open: true,
        })
        continue
      }
      const body = text.slice(openIndex + 1, closeIndex)
      const parsedMenu = parseMenu(body, starts, openIndex + 1, lineNo, menuMatch[2], menuMatch[1], closeIndex)
      menus.push(parsedMenu.menu)
      push(parsedMenu.menu)
      i = parsedMenu.endLine - 1
      // Anything after the closing paren is treated as a separate statement.
      const closeLineStart = starts[parsedMenu.endLine - 1]
      const afterClose = lines[parsedMenu.endLine - 1].slice(closeIndex - closeLineStart + 1).trim()
      if (afterClose && !afterClose.startsWith(';') && !afterClose.startsWith('//')) {
        const trailing = parseStatement(afterClose, parsedMenu.endLine)
        if (trailing) push(trailing)
      }
      continue
    }

    // `}else{` closes the active arm of the innermost if but does not pop the
    // if itself; handle it before the generic closing-brace logic.
    if (/^\s*\}\s*else\b/i.test(line)) {
      const top = stack[stack.length - 1]
      if (top.type === 'if') {
        const body = []
        top.node.elseBody = body
        top.body = body
        const rest = line.replace(/^\s*\}\s*else\s*/i, '').trim()
        if (rest.startsWith('{') && rest.slice(1).trim()) {
          const inline = rest.slice(1).trim().replace(/\}$/, '').trim()
          top.body.push(...parseInlineBody(inline, lineNo))
        }
        continue
      }
    }

    if (ELSE_RE.test(line)) {
      const top = stack[stack.length - 1]
      if (top.type === 'if') {
        const body = []
        top.node.elseBody = body
        top.body = body
        const rest = line.replace(/^\s*else\s*/i, '').trim()
        if (rest.startsWith('{') && rest.slice(1).trim()) {
          const inline = rest.slice(1).trim().replace(/\}$/, '').trim()
          top.body.push(...parseInlineBody(inline, lineNo))
        }
      }
      continue
    }

    if (ELSEIF_RE.test(line)) {
      const top = stack[stack.length - 1]
      const cond = parseCondition(line)
      if (top.type === 'if' && cond) {
        const body = []
        top.node.arms.push({ line: lineNo, cond: cond.text.trim(), body })
        top.body = body
        const open = parseBlockOpen(line, cond.closeIndex)
        if (open.inline) top.body.push(...parseInlineBody(open.inline, lineNo))
      }
      continue
    }

    if (IF_RE.test(line)) {
      const cond = parseCondition(line)
      if (!cond) {
        push(parseStatement(line, lineNo))
        continue
      }
      const arm = { line: lineNo, cond: cond.text.trim(), body: [] }
      const node = { kind: 'if', line: lineNo, arms: [arm], elseBody: null }
      const open = parseBlockOpen(line, cond.closeIndex)
      if (open.inline != null) {
        node.arms[0].body.push(...parseInlineBody(open.inline, lineNo))
        push(node)
      } else if (open.opens) {
        push(node)
        stack.push({ type: 'if', node, body: arm.body })
      } else {
        // Condition without a brace: keep the header as an effect so the
        // following line is not silently reinterpreted.
        push({ kind: 'effect', line: lineNo, assignment: null })
      }
      continue
    }

    if (SWITCH_RE.test(line)) {
      const cond = parseCondition(line)
      const node = { kind: 'switch', line: lineNo, expr: cond ? cond.text.trim() : null, arms: [] }
      const open = cond ? parseBlockOpen(line, cond.closeIndex) : { opens: true, inline: null }
      if (open.opens) {
        push(node)
        stack.push({ type: 'switch', node, body: [] })
      } else {
        push({ kind: 'effect', line: lineNo, assignment: null })
      }
      continue
    }

    if (CASE_RE.test(line)) {
      const top = stack[stack.length - 1]
      if (top.type === 'switch') {
        const cond = parseCondition(line)
        const body = []
        top.node.arms.push({ line: lineNo, label: cond ? cond.text.trim() : null, body })
        top.body = body
        if (cond) {
          const rest = line.slice(cond.closeIndex + 1).trim()
          if (rest && !rest.startsWith(';') && !rest.startsWith('//')) {
            const item = parseStatement(rest, lineNo)
            if (item) body.push(item)
          }
        }
      }
      continue
    }

    if (CLOSE_RE.test(line)) {
      const top = stack[stack.length - 1]
      if (top && top.type === 'if') {
        const next = nextCodeLine(lines, i + 1)
        // Build 6751983 braces each arm body and then continues the same IF
        // with ELSEIF/ELSE. A `}` immediately before one of those lines closes
        // the arm, not the whole conditional.
        if (next != null && (ELSEIF_RE.test(next) || ELSE_RE.test(next) || /^\s*\}\s*else\b/i.test(next))) {
          continue
        }
      }
      while (/^\s*\}/.test(line) && stack.length > 1) {
        stack.pop()
        break
      }
      continue
    }

    const labelMatch = line.match(LABEL_RE)
    if (labelMatch && !DIRECTIVES.has(labelMatch[1].toUpperCase())) {
      push({ kind: 'label', line: lineNo, label: labelMatch[1] })
      continue
    }

    const statement = parseStatement(trimmed, lineNo)
    if (statement) push(statement)
  }

  return {
    name,
    sceneKey: sceneKeyOf(name),
    menus,
    root,
  }
}

export function sceneKeyOf(name) {
  const base = String(name || '').replace(/^\uFEFF/, '').split(/[\\/]/).pop()
  const match = base.match(/^(?:seen)?(\d{4})/i)
  if (match) return match[1]
  return base.replace(/\.ss$/i, '').toLowerCase()
}
