import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const STEAM_APP = '324160'
export const STEAM_BUILD = '6751983'
export const DEFAULT_STEAM_DIR = path.join(os.tmpdir(), 'clannad-steam-pilot-6751983')

export function steamDir() {
  return process.env.CLANNAD_STEAM_DIR || DEFAULT_STEAM_DIR
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

export function repoRoot() {
  return process.cwd()
}

export function readGeneratedPages(root = repoRoot()) {
  const dir = path.join(root, 'generated', 'pages')
  const pages = fs
    .readdirSync(dir)
    .filter((name) => /^\d+\.json$/.test(name))
    .map((name) => readJson(path.join(dir, name)))
    .sort((a, b) => a.page - b.page)
  const byPage = new Map()
  const byId = new Map()
  for (const page of pages) {
    byPage.set(page.page, page)
    for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
      byId.set(node.id, { node, page })
    }
  }
  return { pages, byPage, byId }
}

export function normalizeScene(value) {
  return String(value || '')
    .replace(/^seen/i, '')
    .replace(/\.ss$/i, '')
    .padStart(4, '0')
}

function csvCells(line) {
  const cells = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      cells.push(cell)
      cell = ''
    } else cell += ch
  }
  cells.push(cell)
  return cells
}

export function readTextTables(dir = path.join(steamDir(), 'tables')) {
  const map = new Map()
  if (!fs.existsSync(dir)) return map
  for (const file of fs.readdirSync(dir).filter((name) => /^text\d+\.dbs\.csv$/i.test(name))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, '')
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim() || line.startsWith('#')) continue
      const cells = csvCells(line)
      if (cells.length < 5) continue
      const serial = cells.at(-1).trim().padStart(8, '0')
      if (!/^\d{8}$/.test(serial)) continue
      const ja = (cells[2] || '').trim()
      const zh = (cells[3] || '').trim()
      if (!ja && !zh) continue
      const old = map.get(serial)
      if (old && old.zh !== zh) continue
      map.set(serial, { file, ja, zh })
    }
  }
  return map
}

export function parseSelectArgs(line) {
  const start = line.indexOf('select(')
  if (start < 0) return null
  const args = []
  let value = ''
  let quote = ''
  let escaped = false
  let depth = 1
  for (let i = start + 'select('.length; i < line.length; i++) {
    const ch = line[i]
    if (quotedEscaped(ch, escaped, quote)) {
      escaped = false
      value += ch
      continue
    }
    if (quote) {
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === quote) {
        quote = ''
        continue
      }
      value += ch
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === '(') depth++
    if (ch === ')') {
      depth--
      if (depth === 0) {
        args.push(value.trim())
        break
      }
    }
    if (ch === ',' && depth === 1) {
      args.push(value.trim())
      value = ''
      continue
    }
    value += ch
  }
  return args
}

function quotedEscaped(ch, escaped, quote) {
  return !!(quote && escaped)
}

export function readEnglishSelect(englishDir, scene, line) {
  const file = path.join(englishDir, 'SEEN' + normalizeScene(scene) + '.org')
  if (!fs.existsSync(file)) return { file: null, line, args: null }
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
  for (let offset = 0; offset <= 3; offset++) {
    for (const at of offset === 0 ? [line] : [line - offset, line + offset]) {
      const text = lines[at - 1]
      if (!text || !text.includes('select(')) continue
      const args = parseSelectArgs(text)
      if (args) return { file, line: at, args }
    }
  }
  return { file, line: null, args: null }
}

export function loadShards(dir = steamDir()) {
  if (!fs.existsSync(dir)) throw new Error('Steam pilot directory not found: ' + dir)
  return fs
    .readdirSync(dir)
    .filter((name) => /^bindings-.*\.json$/i.test(name))
    .sort()
    .map((name) => ({ name, data: readJson(path.join(dir, name)) }))
}

function choiceRecord(raw, context) {
  return {
    nodeId: raw.nodeId || raw.id || null,
    guide: raw.guide || raw.text || '',
    serial: raw.serial ? String(raw.serial).padStart(8, '0') : null,
    line: raw.sourceLine ?? raw.line ?? null,
    index: raw.scriptIndex ?? raw.steamIndex ?? raw.index ?? null,
    zh: raw.officialZhHans || raw.zh || '',
    ja: raw.ja || '',
    en: raw.en || '',
    enLine: raw.enLine ?? null,
    context,
  }
}

function scriptMenuId(scene, line) {
  return `${normalizeScene(scene)}:${line}`
}

function menuId(page, scene, line, parentId, groupKey) {
  return `${page}:${parentId || 'ref:' + (groupKey || 'menu')}:${scriptMenuId(scene, line)}`
}

function normalizeFlat(shard) {
  const menus = []
  const bindings = []
  for (const entry of shard.nodes || []) {
    const page = Number(entry.page)
    const status = entry.status || (entry.sites?.length ? 'confirmed' : 'ambiguous')
    const role = entry.role || (status === 'confirmed' ? 'live-choice' : status)
    const parent = {
      page,
      nodeId: entry.nodeId,
      guide: entry.guide || '',
      status,
      role,
      guideKind: entry.guideKind || null,
      guideSource: entry.guideSource || null,
      children: entry.children || [],
      guideNext: (entry.children || []).map((item) => item.nodeId),
      evidence: entry.evidence || '',
      downstream: entry.downstream || '',
      menuIds: [],
    }
    bindings.push({ ...parent, kind: 'parent' })
    for (const site of entry.sites || []) {
      const id = menuId(page, site.scene, site.line, entry.nodeId)
      const menu = {
        id,
        scriptMenuId: scriptMenuId(site.scene, site.line),
        page,
        parentId: entry.nodeId,
        scene: site.scene,
        menuLine: site.line,
        role,
        status,
        evidence: entry.evidence || '',
        choices: [],
      }
      for (const item of site.choices || []) {
        const choice = choiceRecord(item, id)
        menu.choices.push(choice)
        bindings.push({
          page,
          nodeId: item.nodeId,
          parentId: entry.nodeId,
          menuId: id,
          scriptMenuId: menu.scriptMenuId,
          guide: choice.guide,
          guideKind: 'option',
          status,
          role,
          scene: site.scene,
          menuLine: site.line,
          line: choice.line,
          serial: choice.serial,
          index: choice.index,
          zh: choice.zh,
          ja: choice.ja,
          en: choice.en,
          enLine: choice.enLine,
          evidence: entry.evidence || '',
          kind: 'choice',
        })
      }
      menu.choices.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      menus.push(menu)
      parent.menuIds.push(id)
    }
  }
  return { menus, bindings }
}

function findParent(pageData, childIds) {
  const wanted = new Set(childIds)
  let best = null
  for (const node of [...(pageData.metadataNodes || []), ...(pageData.nodes || [])]) {
    if (wanted.has(node.id)) continue
    const outgoing = (pageData.edges || []).filter((edge) => edge.from === node.id).map((edge) => edge.to)
    if (!outgoing.length) continue
    const overlap = outgoing.filter((id) => wanted.has(id)).length
    if (!overlap) continue
    const exact = outgoing.length === wanted.size && outgoing.every((id) => wanted.has(id)) ? 1000 : 0
    const score = exact + overlap
    if (!best || score > best.score) best = { node, score }
  }
  return best?.node || null
}

function normalizePages(shard, generated) {
  const menus = []
  const bindings = []
  for (const pageData of shard.pages || []) {
    const page = Number(pageData.page)
    const rawGroups = pageData.groups || []
    const mergedSingles = new Map()
    for (const group of rawGroups) {
      const ids = group.guideNodeIds || []
      if (ids.length !== 1) continue
      const key = group.menu || ids[0]
      let merged = mergedSingles.get(key)
      if (!merged) {
        merged = { menu: group.menu, guideNodeIds: [], role: group.role }
        mergedSingles.set(key, merged)
      }
      merged.guideNodeIds.push(ids[0])
      if (group.role === 'live-choice') merged.role = 'live-choice'
    }
    const groups = rawGroups.map((group) =>
      (group.guideNodeIds || []).length === 1
        ? mergedSingles.get(group.menu || group.guideNodeIds[0])
        : group,
    )
    const groupByNode = new Map()
    for (const group of groups) {
      for (const id of group.guideNodeIds || []) groupByNode.set(id, group)
    }
    const pageDoc = generated.byPage.get(page)
    const parentCache = new Map()
    function parentFor(group) {
      if (!group || !pageDoc) return null
      const key = (group.guideNodeIds || []).join('|')
      if (!parentCache.has(key)) parentCache.set(key, findParent(pageDoc, group.guideNodeIds || []))
      return parentCache.get(key)
    }
    for (const entry of pageData.nodes || []) {
      const status = entry.status || 'ambiguous'
      const group = groupByNode.get(entry.id)
      const role = entry.role || group?.role || (status === 'confirmed' ? 'live-choice' : status)
      const parent = status === 'confirmed' ? parentFor(group) : null
      const parentId = parent?.id || null
      const groupKey = (group?.guideNodeIds || []).join('|') || entry.id
      const guideNext = entry.guideNext || (entry.children || []).map((item) => item.nodeId)
      if (status === 'confirmed') {
        const id = menuId(page, entry.scene, entry.menuLine, parentId, groupKey)
        let menu = menus.find((item) => item.id === id)
        if (!menu) {
          menu = {
            id,
            scriptMenuId: scriptMenuId(entry.scene, entry.menuLine),
            page,
            parentId,
            scene: entry.scene,
            menuLine: entry.menuLine,
            role,
            status,
            evidence: entry.basis || '',
            sequenceReview: pageData.sequenceReview || '',
            choices: [],
          }
          menus.push(menu)
        } else {
          if (role === 'live-choice' && menu.role !== 'live-choice') menu.role = 'live-choice'
          if (!menu.parentId && parentId) menu.parentId = parentId
        }
        const choice = choiceRecord(entry, id)
        if (!menu.choices.some((item) => item.serial === choice.serial && item.index === choice.index)) {
          menu.choices.push(choice)
        }
        bindings.push({
          page,
          nodeId: entry.id,
          parentId,
          menuId: id,
          scriptMenuId: menu.scriptMenuId,
          guide: entry.guide || '',
          guideKind: entry.guideKind || null,
          guideSource: entry.guideSource || null,
          status,
          role,
          scene: entry.scene,
          menuLine: entry.menuLine,
          line: choice.line,
          serial: choice.serial,
          index: choice.index,
          zh: choice.zh,
          ja: choice.ja,
          en: choice.en,
          enLine: choice.enLine,
          evidence: entry.basis || '',
          guideNext,
          kind: 'choice',
        })
      } else {
        bindings.push({
          page,
          nodeId: entry.id,
          parentId: null,
          guide: entry.guide || '',
          guideKind: entry.guideKind || null,
          guideSource: entry.guideSource || null,
          status,
          role,
          children: entry.children || [],
          guideNext,
          evidence: entry.basis || '',
          kind: 'parent',
        })
      }
    }
  }
  for (const menu of menus) {
    menu.choices.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  }
  return { menus, bindings }
}

function bindingKey(item) {
  return `${item.page}:${item.nodeId}:${item.menuId || ''}`
}

export function normalizeShards(shards, generated) {
  const all = shards.flatMap(({ data }) =>
    Array.isArray(data.nodes) ? [normalizeFlat(data)] : [normalizePages(data, generated)],
  )
  const menus = []
  const bindings = []
  const seenMenus = new Set()
  for (const item of all.flatMap((part) => part.menus)) {
    const key = item.id
    const old = menus.find((menu) => menu.id === key)
    if (!old) {
      menus.push(item)
      continue
    }
    if (item.role === 'live-choice' && old.role !== 'live-choice') old.role = 'live-choice'
    if (!old.parentId && item.parentId) old.parentId = item.parentId
    for (const choice of item.choices) {
      if (
        !old.choices.some(
          (existing) => existing.nodeId === choice.nodeId || existing.serial === choice.serial,
        )
      )
        old.choices.push(choice)
    }
    old.choices.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  }
  for (const item of all.flatMap((part) => part.bindings)) {
    const key = bindingKey(item)
    if (seenMenus.has(key)) continue
    seenMenus.add(key)
    bindings.push(item)
  }
  menus.sort((a, b) => a.page - b.page || a.menuLine - b.menuLine || String(a.id).localeCompare(String(b.id)))
  bindings.sort((a, b) => a.page - b.page || String(a.nodeId).localeCompare(String(b.nodeId)))
  return { menus, bindings }
}

export function attachGenerated(bindings, menus, generated) {
  const issues = []
  const byNode = new Map()
  const byMenu = new Map(menus.map((menu) => [menu.id, menu]))
  const parents = new Map()
  for (const item of bindings) {
    if (byNode.has(item.nodeId)) {
      const old = byNode.get(item.nodeId)
      if (old.menuId === item.menuId) continue
      old.alternateMenus = [...(old.alternateMenus || []), item.menuId]
      continue
    }
    const found = generated.byId.get(item.nodeId)
    if (!found) {
      issues.push({ level: 'error', code: 'missing-node', nodeId: item.nodeId, page: item.page })
      continue
    }
    const actual = found.node.text || ''
    if (item.guide && item.guide !== actual) {
      issues.push({
        level: 'warning',
        code: 'guide-text-mismatch',
        nodeId: item.nodeId,
        page: item.page,
        expected: item.guide,
        actual,
      })
    }
    const record = {
      ...item,
      guide: actual || item.guide,
      manuscriptGuide: actual && item.guide && item.guide !== actual ? item.guide : undefined,
      actualGuide: actual,
      pageDoc: found.page.page,
    }
    byNode.set(item.nodeId, record)
    if (item.kind === 'parent') {
      parents.set(item.nodeId, record)
      const outgoing = (found.page.edges || [])
        .filter((edge) => edge.from === item.nodeId)
        .map((edge) => edge.to)
      const expected = item.guideNext || []
      if (expected.length && outgoing.length) {
        const a = [...expected].sort().join('|')
        const b = [...outgoing].sort().join('|')
        if (a !== b) {
          issues.push({
            level: 'warning',
            code: 'child-edge-mismatch',
            nodeId: item.nodeId,
            page: item.page,
            expected,
            actual: outgoing,
          })
        }
      }
    }
  }
  for (const menu of menus) {
    const parent = menu.parentId ? generated.byId.get(menu.parentId) : null
    if (menu.parentId && !parent) {
      issues.push({ level: 'error', code: 'missing-parent', menuId: menu.id, parentId: menu.parentId })
    }
    const seen = new Set()
    for (const choice of menu.choices) {
      if (choice.index == null || choice.index < 0) {
        issues.push({ level: 'error', code: 'missing-index', menuId: menu.id, nodeId: choice.nodeId })
      }
      if (seen.has(choice.index)) {
        issues.push({ level: 'error', code: 'duplicate-index', menuId: menu.id, index: choice.index })
      }
      seen.add(choice.index)
      if (!choice.serial || !choice.zh) {
        issues.push({ level: 'error', code: 'missing-official-text', menuId: menu.id, nodeId: choice.nodeId })
      }
    }
  }
  return { byNode, byMenu, parents, issues }
}

export function addDynamicChoices(menus, dir = steamDir()) {
  const file = path.join(dir, 'english-dynamic-evidence.json')
  if (!fs.existsSync(file)) return { added: 0, matched: 0 }
  const evidence = readJson(file)
  let added = 0
  let matched = 0
  for (const menu of menus) {
    const scene = normalizeScene(menu.scene)
    const entry = evidence[scene]
    if (!entry) continue
    if (Number(menu.menuLine) !== Number(entry.zhCallLine)) continue
    const bySerial = new Map(menu.choices.map((choice) => [choice.serial, choice]))
    for (const [index, item] of entry.choices.entries()) {
      const serial = String(item.serial).padStart(8, '0')
      const choice = bySerial.get(serial)
      if (choice) {
        choice.en = item.english
        choice.enStatus = 'verified'
        choice.enLine = entry.enCallLine
        choice.ja = item.japanese || choice.ja
        choice.zh = item.zhHans || choice.zh
        choice.line = item.sourceLine ?? choice.line
        matched++
      } else {
        menu.choices.push({
          nodeId: null,
          guide: null,
          serial,
          line: item.sourceLine ?? null,
          index,
          zh: item.zhHans || '',
          ja: item.japanese || '',
          en: item.english || '',
          enStatus: 'verified',
          enLine: entry.enCallLine,
          extra: true,
        })
        added++
      }
    }
    menu.choices.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    menu.evidence = [menu.evidence, 'english-dynamic-evidence.json:' + scene].filter(Boolean).join(' ')
  }
  return { added, matched }
}

export function enrichEnglish(menus, bindings, dir = steamDir()) {
  const candidatesFile = path.join(dir, 'english-shape-candidates.json')
  const extraFile = path.join(dir, 'english-extra.json')
  const candidates = fs.existsSync(candidatesFile) ? readJson(candidatesFile) : {}
  const extra = fs.existsSync(extraFile) ? readJson(extraFile) : {}
  const englishDir = path.join(dir, 'english')
  const all = { ...candidates, ...extra }
  const issues = []
  const byNode = new Map(bindings.map((item) => [item.nodeId, item]))
  let verified = 0
  let missing = 0
  for (const menu of menus) {
    for (const choice of menu.choices) {
      const candidate = all[choice.serial]
      if (!candidate) {
        missing++
        continue
      }
      const sameScene = normalizeScene(candidate.scene) === normalizeScene(menu.scene)
      const sameLine = Number(candidate.zhLine) === Number(choice.line)
      const sameIndex = Number(candidate.enIndex) === Number(choice.index)
      const sameZh = normalizeText(candidate.zh) === normalizeText(choice.zh)
      if (!sameScene || !sameLine || !sameIndex || !sameZh) {
        issues.push({
          level: 'warning',
          code: 'english-shape-mismatch',
          menuId: menu.id,
          nodeId: choice.nodeId,
          serial: choice.serial,
          sameScene,
          sameLine,
          sameIndex,
          sameZh,
        })
        continue
      }
      const select = readEnglishSelect(englishDir, menu.scene, candidate.enLine)
      const arg = select.args?.[candidate.enIndex]
      if (!select.args || normalizeText(arg) !== normalizeText(candidate.en)) {
        issues.push({
          level: 'warning',
          code: 'english-select-mismatch',
          menuId: menu.id,
          nodeId: choice.nodeId,
          serial: choice.serial,
          expected: candidate.en,
          actual: arg ?? null,
          file: select.file,
          line: select.line,
        })
        continue
      }
      choice.en = candidate.en
      choice.enStatus = 'verified'
      choice.enLine = select.line
      const node = byNode.get(choice.nodeId)
      if (node) {
        node.en = choice.en
        node.enStatus = 'verified'
        node.enLine = select.line
      }
      verified++
    }
  }
  return { verified, missing, issues }
}

export function enrichTables(menus, bindings, dir = steamDir()) {
  const tables = readTextTables(path.join(dir, 'tables'))
  const issues = []
  const byNode = new Map(bindings.map((item) => [item.nodeId, item]))
  let ja = 0
  let zh = 0
  for (const menu of menus) {
    for (const choice of menu.choices) {
      const row = tables.get(choice.serial)
      if (!row) {
        issues.push({
          level: 'warning',
          code: 'missing-table-row',
          menuId: menu.id,
          nodeId: choice.nodeId,
          serial: choice.serial,
        })
        continue
      }
      if (normalizeText(row.zh) !== normalizeText(choice.zh)) {
        issues.push({
          level: 'warning',
          code: 'zh-table-mismatch',
          menuId: menu.id,
          nodeId: choice.nodeId,
          serial: choice.serial,
          expected: choice.zh,
          actual: row.zh,
        })
      } else zh++
      if (row.ja) {
        choice.ja = row.ja
        choice.jaStatus = 'verified'
        const node = byNode.get(choice.nodeId)
        if (node) {
          node.ja = row.ja
          node.jaStatus = 'verified'
        }
        ja++
      }
    }
  }
  return { tables: tables.size, ja, zh, issues }
}

export function enrichWitnesses(bindings, root = repoRoot(), dir = steamDir()) {
  const file = path.join(root, 'scripts', 'steam', 'witnesses.json')
  if (!fs.existsSync(file)) return []
  const map = readJson(file)
  const tables = readTextTables(path.join(dir, 'tables'))
  const candidatesFile = path.join(dir, 'english-shape-candidates.json')
  const candidates = fs.existsSync(candidatesFile) ? readJson(candidatesFile) : {}
  const englishDir = path.join(dir, 'english')
  const issues = []
  const seen = new Set()
  for (const [nodeId, serials] of Object.entries(map)) {
    const node = bindings.find((item) => item.nodeId === nodeId)
    if (!node) {
      issues.push({ level: 'warning', code: 'witness-node-missing', nodeId })
      continue
    }
    node.witnesses = serials.map((raw) => {
      const serial = String(raw).padStart(8, '0')
      const row = tables.get(serial)
      const candidate = candidates[serial]
      let en = ''
      let enStatus = 'missing'
      if (candidate) {
        const select = readEnglishSelect(englishDir, candidate.scene, candidate.enLine)
        const arg = select.args?.[candidate.enIndex]
        if (select.args && normalizeText(arg) === normalizeText(candidate.en)) {
          en = candidate.en
          enStatus = 'verified'
        } else {
          issues.push({
            level: 'warning',
            code: 'witness-english-mismatch',
            nodeId,
            serial,
            expected: candidate.en,
            actual: arg ?? null,
          })
        }
      }
      return {
        serial,
        scene: candidate?.scene ? 'seen' + normalizeScene(candidate.scene) + '.ss' : null,
        line: candidate?.zhLine ?? null,
        index: candidate?.enIndex ?? null,
        zh: row?.zh || candidate?.zh || '',
        ja: row?.ja || '',
        en,
        enStatus,
      }
    })
    seen.add(nodeId)
  }
  return issues
}

export function enrichMenuNotes(menus, root = repoRoot()) {
  const file = path.join(root, 'scripts', 'steam', 'menu-notes.json')
  if (!fs.existsSync(file)) return []
  const notes = readJson(file)
  const issues = []
  for (const [scriptMenuId, entry] of Object.entries(notes)) {
    const matches = menus.filter((menu) => menu.scriptMenuId === scriptMenuId)
    if (!matches.length) {
      issues.push({ level: 'warning', code: 'menu-note-target-missing', scriptMenuId })
      continue
    }
    for (const menu of matches) {
      menu.note = entry.note
      for (const choice of menu.choices) {
        if (entry.choices?.[choice.serial]) choice.outcome = entry.choices[choice.serial]
      }
    }
  }
  return issues
}

export function enrichMenuVariants(menus, root = repoRoot(), dir = steamDir()) {
  const file = path.join(root, 'scripts', 'steam', 'menu-variants.json')
  if (!fs.existsSync(file)) return []
  const variants = readJson(file)
  const tables = readTextTables(path.join(dir, 'tables'))
  const candidatesFile = path.join(dir, 'english-shape-candidates.json')
  const candidates = fs.existsSync(candidatesFile) ? readJson(candidatesFile) : {}
  const englishDir = path.join(dir, 'english')
  const issues = []
  for (const [scriptMenuId, entry] of Object.entries(variants)) {
    const matches = menus.filter((menu) => menu.scriptMenuId === scriptMenuId)
    if (!matches.length) {
      issues.push({ level: 'warning', code: 'menu-variant-target-missing', scriptMenuId })
      continue
    }
    for (const menu of matches) {
      menu.variantNote = entry.note
      menu.variants = entry.variants.map((variant) => {
        const active = variant.serials.some((serial) =>
          menu.choices.some((choice) => choice.serial === serial),
        )
        return {
          id: variant.id,
          partner: variant.partner,
          active,
          choices: variant.serials.map((raw) => {
            const serial = String(raw).padStart(8, '0')
            const row = tables.get(serial)
            const candidate = candidates[serial]
            let en = ''
            if (candidate) {
              const select = readEnglishSelect(englishDir, candidate.scene, candidate.enLine)
              const arg = select.args?.[candidate.enIndex]
              if (select.args && normalizeText(arg) === normalizeText(candidate.en)) en = candidate.en
            }
            return {
              serial,
              zh: row?.zh || candidate?.zh || '',
              ja: row?.ja || '',
              en,
              index: candidate?.enIndex ?? null,
              line: candidate?.zhLine ?? null,
            }
          }),
        }
      })
    }
  }
  return issues
}

export function enrichMenuRefs(bindings, root = repoRoot()) {
  const file = path.join(root, 'scripts', 'steam', 'menu-refs.json')
  if (!fs.existsSync(file)) return []
  const refs = readJson(file)
  const issues = []
  for (const [nodeId, menuIds] of Object.entries(refs)) {
    const node = bindings.find((item) => item.nodeId === nodeId)
    if (!node) {
      issues.push({ level: 'warning', code: 'menu-ref-node-missing', nodeId })
      continue
    }
    node.menuRefs = menuIds
  }
  return issues
}

export function normalizeText(value) {
  return String(value || '')
    .replace(/\s+/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .trim()
}

export function computeCoverage(generated, bindings, menus) {
  const boundPages = new Set(bindings.map((item) => item.page))
  const parents = bindings.filter((item) => item.kind === 'parent')
  const choices = menus.flatMap((menu) => menu.choices)
  const uniqueChoices = new Map()
  for (const choice of choices) {
    if (choice.serial) uniqueChoices.set(choice.serial, choice)
  }
  const unique = [...uniqueChoices.values()]
  const uniqueNodes = new Map()
  for (const item of bindings) {
    if (!uniqueNodes.has(item.nodeId)) uniqueNodes.set(item.nodeId, item)
  }
  const nodeList = [...uniqueNodes.values()]
  const byStatus = { confirmed: 0, 'author-only': 0, ambiguous: 0 }
  for (const item of nodeList) byStatus[item.status] = (byStatus[item.status] || 0) + 1
  const live = new Set(menus.filter((menu) => menu.role === 'live-choice').map((menu) => menu.scriptMenuId))
  const historical = new Set(
    menus.filter((menu) => menu.role === 'historical-reference').map((menu) => menu.scriptMenuId),
  )
  const scriptMenus = new Set(menus.map((menu) => menu.scriptMenuId))
  return {
    pages: { bound: boundPages.size, total: generated.pages.length },
    menus: {
      total: menus.length,
      scriptMenus: scriptMenus.size,
      live: live.size,
      historical: historical.size,
      liveOccurrences: menus.filter((menu) => menu.role === 'live-choice').length,
      historicalOccurrences: menus.filter((menu) => menu.role === 'historical-reference').length,
      other: menus.length - menus.filter((menu) => menu.role === 'live-choice' || menu.role === 'historical-reference').length,
    },
    nodes: {
      total: generated.pages.reduce(
        (sum, page) => sum + (page.metadataNodes || []).length + (page.nodes || []).length,
        0,
      ),
      bound: nodeList.length,
      occurrences: bindings.length,
      parents: nodeList.filter((item) => item.kind === 'parent').length,
      confirmed: byStatus.confirmed || 0,
      authorOnly: byStatus['author-only'] || 0,
      ambiguous: byStatus.ambiguous || 0,
    },
    choices: {
      total: unique.length,
      occurrences: choices.length,
      zh: unique.filter((choice) => choice.zh).length,
      ja: unique.filter((choice) => choice.ja).length,
      en: unique.filter((choice) => choice.en).length,
      enVerified: unique.filter((choice) => choice.enStatus === 'verified').length,
    },
    pilotPages: [2, 18, 23],
    pilotReady: [2, 18, 23].every((page) => boundPages.has(page)),
  }
}
