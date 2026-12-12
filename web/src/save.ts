// Read-only parser for the current CLANNAD Steam (SiglusEngine) save files.
//
// The container layout, LZSS framing and outer XOR table were verified against
// Jirehlov/SiglusSceneScriptUtility 0.5.9, which is released under the Unlicense
// or 0BSD. The field meanings below come from the installed Chinese Steam
// build's own SceneZH.pck sources (_CL_sys01.inc).

export class SaveFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SaveFormatError'
  }
}

export const ORB_PROGRESS_PREFIX = '光玉 '
export const MAX_ORBS = 13

// Guide-mapped Steam clear and first-award flags. The planner's catalog test
// checks coverage against the section bindings, including the Fuko spend.
// Title mode's promotion to After Story (seen0001.ss:859).
export const AFTER_STORY_CLEAR_FLAGS = [1, 2, 3, 4, 5, 6, 9, 12, 13, 15, 30, 31]
export const PLANNER_CLEAR_FLAGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 30, 31, 32, 33, 43]
export const plannerClearKey = (flag: number) => 'clear:' + flag

const EXTRA_GLOBAL_TARGET_FLAGS: Record<string, number[]> = {
  after_story_1860: [35],
  gunfight_0760: [42, 119],
  fujibayashi_0490: [113],
  apr20_0360: [120],
  apr23_0560: [122],
}

// Nagisa's Good Ending writes these answers at seen6514.ss:725–738.
function schoolAnswers(g: number[]) {
  if (g[1] !== 1 || ![52, 55, 56, 57, 58, 59, 60, 61, 62, 63].every(i => g[i] === 0 || g[i] === 1)) return
  return {
    nagisa_1780: g[56] ? 'nagisa_1790' : 'nagisa_1800',
    apr20_0210: g[55] ? 'apr20_0220' : g[62] ? 'apr20_0230' : null,
    apr22_0180: g[52] ? 'apr22_0190' : 'apr22_0200',
    nagisa_0520: g[58] ? 'nagisa_0520' : null,
    apr22_0310: g[59] ? 'apr22_0320' : 'apr22_0330',
    apr23_1100: g[57] ? 'apr23_1110' : 'apr23_1120',
    nagisa_0110: g[60] ? 'nagisa_0120' : g[61] || g[57] ? 'nagisa_0130' : null,
    nagisa_0930: g[63] ? 'nagisa_0930' : null,
  }
}

const MAX_UNPACKED = 64 * 1024 * 1024
const TPC = hexToBytes(
  '8be55dc3a1e030440085c074095f5e33c05b8be55dc38b450c85c075148b55ec83c220526a00e8f528010083c40889450c8b45e46a006a005053ff1534b143008b451085c074058b4dec89088a45f084c07578a1e03044008b7de88b750c85c075448b1dd0b0430085ff763781ff000004006a0076438b45f88d55fc5268000004005650ff152cb143006a05ffd3a1e030440081ef0000040081c60000040085c074c58b5df853e8f4fbffff8b450c83c4045f5e5b8be55dc38b55f88d4dfc51575652ff152cb14300ebd88b45e883c020506a00e8472801008b7de88945f48bf0a1e030440083c40885c075568b1dd0b0430085ff764981ff000004006a0076',
)

function hexToBytes(value: string): Uint8Array {
  const out = new Uint8Array(value.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16)
  return out
}

function xorTpc(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ TPC[i % TPC.length]
  return out
}

function unpackLzss(source: Uint8Array): Uint8Array {
  if (source.length < 8) throw new SaveFormatError('Truncated save data.')
  const view = new DataView(source.buffer, source.byteOffset, source.byteLength)
  const originalSize = view.getUint32(4, true)
  if (originalSize === 0) return new Uint8Array()
  if (originalSize > MAX_UNPACKED) throw new SaveFormatError('Save data is too large.')

  const out = new Uint8Array(originalSize)
  let outPos = 0
  let sourcePos = 8
  while (outPos < originalSize) {
    if (sourcePos >= source.length) throw new SaveFormatError('Truncated save data.')
    let flags = source[sourcePos++]
    for (let bit = 0; bit < 8 && outPos < originalSize; bit++) {
      if (flags & 1) {
        if (sourcePos >= source.length) throw new SaveFormatError('Truncated save data.')
        out[outPos++] = source[sourcePos++]
      } else {
        if (sourcePos + 2 > source.length) throw new SaveFormatError('Truncated save data.')
        const token = source[sourcePos] | (source[sourcePos + 1] << 8)
        sourcePos += 2
        const offset = token >> 4
        const length = (token & 0x0f) + 2
        if (offset === 0 || offset > outPos) throw new SaveFormatError('Invalid save data.')
        for (let i = 0; i < length && outPos < originalSize; i++) {
          out[outPos] = out[outPos - offset]
          outPos++
        }
      }
      flags >>= 1
    }
  }
  return out
}

function unpackPayload(blob: Uint8Array, offset: number, size: number): Uint8Array {
  if (size <= 0 || offset < 0 || offset + size > blob.length) {
    throw new SaveFormatError('Truncated save data.')
  }
  return unpackLzss(xorTpc(blob.subarray(offset, offset + size)))
}

class Reader {
  pos = 0
  private readonly bytes: Uint8Array
  private readonly view: DataView
  private readonly decoder = new TextDecoder('utf-16le')

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get length(): number {
    return this.bytes.length
  }

  private require(size: number) {
    if (size < 0 || this.pos + size > this.bytes.length) {
      throw new SaveFormatError('Truncated save data.')
    }
  }

  u8(): number {
    this.require(1)
    return this.bytes[this.pos++]
  }

  u16(): number {
    this.require(2)
    const value = this.view.getUint16(this.pos, true)
    this.pos += 2
    return value
  }

  raw(start: number, size: number): Uint8Array {
    if (start < 0 || size < 0 || start + size > this.bytes.length) {
      throw new SaveFormatError('Truncated save data.')
    }
    return this.bytes.slice(start, start + size)
  }

  i32(): number {
    this.require(4)
    const value = this.view.getInt32(this.pos, true)
    this.pos += 4
    return value
  }

  u32(): number {
    this.require(4)
    const value = this.view.getUint32(this.pos, true)
    this.pos += 4
    return value
  }

  skip(size: number) {
    this.require(size)
    this.pos += size
  }

  str(end = this.length): string {
    if (this.pos + 4 > end) throw new SaveFormatError('Truncated save string.')
    const length = this.i32()
    if (length < 0 || length > 0x100000 || this.pos + length * 2 > end) throw new SaveFormatError('Invalid save string.')
    this.require(length * 2)
    const value = this.decoder.decode(this.bytes.subarray(this.pos, this.pos + length * 2))
    this.pos += length * 2
    return value
  }

  fixedIntList(): number[] {
    const start = this.pos
    const jump = this.i32()
    const count = this.i32()
    if (jump < start + 8 || jump > this.length || count < 0) {
      throw new SaveFormatError('Invalid save array.')
    }
    if (start + 8 + count * 4 > jump) throw new SaveFormatError('Truncated save array.')
    const values = new Array<number>(count)
    for (let i = 0; i < count; i++) values[i] = this.i32()
    this.pos = jump
    return values
  }

  fixedStrList(): string[] {
    const start = this.pos
    const jump = this.i32()
    const count = this.i32()
    if (jump < start + 8 || jump > this.length || count < 0 || count > 0x200000 || start + 8 + count * 4 > jump) {
      throw new SaveFormatError('Invalid save string array.')
    }
    const values = new Array<string>(count)
    for (let i = 0; i < count; i++) values[i] = this.str(jump)
    this.pos = jump
    return values
  }
}

export type GlobalSave = {
  kind: 'global'
  G: number[]
}

export type LocalSave = {
  kind: 'slot'
  savedAt: {
    year: number
    month: number
    day: number
    hour: number
    minute: number
    second: number
    millisecond: number
  }
  title: string
  scene: string
}

export type ParsedSave = GlobalSave | LocalSave

export type SaveFactKey = 'orbs' | 'master' | 'hit64' | 'savedAt' | 'title' | 'scene'

export type SaveReport = {
  kind: ParsedSave['kind']
  facts: { key: SaveFactKey; value: string }[]
  import: {
    inspectOnly: boolean
    orbs?: number
    events: string[]
    schoolHistory?: Record<string, string | null>
    targets?: { id: string; cleared: boolean }[]
    clears?: { flag: number; cleared: boolean }[]
  }
}

function isGlobalHeader(blob: Uint8Array): boolean {
  if (blob.length < 12) return false
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  if (view.getInt32(0, true) !== 2 || view.getInt32(4, true) !== 0) return false
  const size = view.getInt32(8, true)
  return size > 0 && size === blob.length - 12
}

function parseGlobal(blob: Uint8Array): GlobalSave {
  const header = new Reader(blob)
  header.i32()
  header.i32()
  const size = header.i32()
  const payload = unpackPayload(blob, 12, size)
  const reader = new Reader(payload)
  reader.skip(8)
  const G = reader.fixedIntList()
  reader.fixedIntList()
  reader.fixedStrList()
  reader.fixedStrList()
  reader.u32()

  const cgStart = reader.pos
  if (cgStart + 12 <= reader.length) {
    const candidate = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
    const first = candidate.getInt32(cgStart, true)
    const jump = candidate.getInt32(cgStart + 4, true)
    const count = candidate.getInt32(cgStart + 8, true)
    if (
      first === 0 &&
      cgStart + 12 <= jump &&
      jump <= reader.length &&
      count >= 0 &&
      count <= 200_000
    ) {
      reader.pos = cgStart + 4
    }
  }
  reader.fixedIntList()

  if (reader.pos + 8 <= reader.length) {
    const p = reader.pos
    const candidate = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
    const jump = candidate.getInt32(p, true)
    const count = candidate.getInt32(p + 4, true)
    if (p + 8 <= jump && jump <= reader.length && count >= 0 && p + 8 + count * 4 <= jump) {
      reader.fixedIntList()
    }
  }

  const chrkoeCount = reader.u32()
  if (chrkoeCount > 100_000) throw new SaveFormatError('Invalid character table.')
  for (let i = 0; i < chrkoeCount; i++) {
    reader.str()
    reader.u8()
  }

  return { kind: 'global', G }
}

type LocalEntry = {
  title: string
  scene: string
}

function readLocalEntry(reader: Reader): LocalEntry {
  for (let i = 0; i < 7; i++) reader.u16()
  reader.str()
  reader.str()
  const title = reader.str()
  reader.str()
  reader.str()
  const streamSize = reader.i32()
  if (streamSize < 0 || reader.pos + streamSize > reader.length) {
    throw new SaveFormatError('Truncated save stream.')
  }
  const stream = new Reader(reader.raw(reader.pos, streamSize))
  reader.pos += streamSize
  const scene = stream.str()
  stream.i32()
  const exSize = reader.i32()
  if (exSize < 0 || reader.pos + exSize > reader.length) {
    throw new SaveFormatError('Truncated save metadata.')
  }
  reader.pos += exSize
  return { title, scene }
}

function isLocalHeader(blob: Uint8Array): boolean {
  if (blob.length < 4652) return false
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  if (view.getInt32(0, true) !== 1 || view.getInt32(4, true) !== 0) return false
  const year = view.getInt32(8, true)
  const month = view.getInt32(12, true)
  const day = view.getInt32(16, true)
  const weekday = view.getInt32(20, true)
  const hour = view.getInt32(24, true)
  const minute = view.getInt32(28, true)
  const second = view.getInt32(32, true)
  const millisecond = view.getInt32(36, true)
  if (
    year < 1970 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    weekday < 0 ||
    weekday > 6 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59 ||
    millisecond < 0 ||
    millisecond > 999
  ) {
    return false
  }
  const size = view.getInt32(4648, true)
  return size > 0 && size === blob.length - 4652
}

function parseLocal(blob: Uint8Array): LocalSave {
  const reader = new Reader(blob)
  reader.i32()
  reader.i32()
  const savedAt = {
    year: reader.i32(),
    month: reader.i32(),
    day: reader.i32(),
    weekday: reader.i32(),
    hour: reader.i32(),
    minute: reader.i32(),
    second: reader.i32(),
    millisecond: reader.i32(),
  }
  reader.pos = 40
  const decoder = new TextDecoder('utf-16le')
  const strings: string[] = []
  for (let i = 0; i < 7; i++) {
    const end = reader.pos + 512
    const value = decoder.decode(blob.subarray(reader.pos, end))
    const nul = value.indexOf('\u0000')
    strings.push(nul >= 0 ? value.slice(0, nul) : value)
    reader.pos = end
  }
  reader.pos = 4648
  const size = reader.i32()
  const payload = unpackPayload(blob, 4652, size)
  const payloadReader = new Reader(payload)
  const entry = readLocalEntry(payloadReader)
  const selectSaves = payloadReader.i32()
  if (selectSaves < 0 || selectSaves > 10_000) {
    throw new SaveFormatError('Invalid selection table.')
  }
  for (let i = 0; i < selectSaves; i++) readLocalEntry(payloadReader)

  return {
    kind: 'slot',
    savedAt: {
      year: savedAt.year,
      month: savedAt.month,
      day: savedAt.day,
      hour: savedAt.hour,
      minute: savedAt.minute,
      second: savedAt.second,
      millisecond: savedAt.millisecond,
    },
    title: entry.title || strings[2],
    scene: entry.scene,
  }
}

export function parseSaveBuffer(input: Uint8Array): ParsedSave {
  const blob = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (isLocalHeader(blob)) return parseLocal(blob)
  if (isGlobalHeader(blob)) return parseGlobal(blob)
  throw new SaveFormatError('Unsupported save file.')
}

function formatSavedAt(save: LocalSave): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${String(save.savedAt.year).padStart(4, '0')}-${two(save.savedAt.month)}-${two(
    save.savedAt.day,
  )} ${two(save.savedAt.hour)}:${two(save.savedAt.minute)}`
}

export function describeSave(save: ParsedSave): SaveReport {
  if (save.kind === 'slot') {
    return {
      kind: 'slot',
      facts: [
        { key: 'savedAt', value: formatSavedAt(save) },
        { key: 'title', value: save.title || '—' },
        { key: 'scene', value: save.scene || '—' },
      ],
      import: { inspectOnly: true, events: [] },
    }
  }

  const orbValue = save.G[0]
  const orbs = Number.isInteger(orbValue) && orbValue >= 0 && orbValue <= 13 ? orbValue : undefined
  const achievement = (...values: number[]) =>
    values.includes(1) ? true : values.every(value => value === 0) ? false : undefined
  const targets = Object.entries(EXTRA_GLOBAL_TARGET_FLAGS).flatMap(([id, flags]) => {
    if (!flags.every(i => save.G[i] === 0 || save.G[i] === 1)) return []
    return [{ id, cleared: flags.some(i => save.G[i] === 1) }]
  })
  const master = achievement(save.G[22], save.G[117])
  const hit64 = achievement(save.G[118])
  const events: string[] = []
  if (master) events.push('Master')
  if (hit64) events.push('64HIT')
  const clears = PLANNER_CLEAR_FLAGS.flatMap(flag => {
    const value = save.G[flag]
    return value === 0 || value === 1 ? [{ flag, cleared: value === 1 }] : []
  })
  return {
    kind: 'global',
    facts: [
      { key: 'orbs', value: orbs === undefined ? '—' : String(orbs) },
      { key: 'master', value: master === undefined ? '—' : String(master) },
      { key: 'hit64', value: hit64 === undefined ? '—' : String(hit64) },
    ],
    import: { inspectOnly: false, orbs, events, clears, targets, schoolHistory: schoolAnswers(save.G) },
  }
}

/**
 * G[0] is the game's current light count, not a lifetime total. It is
 * decremented when an orb is spent (seen6429.ss:414, seen6729.ss:322), tested
 * as light < 11 at seen6800.ss:10667 and light == 13 at seen6801.ss:5055.
 */
export function countOrbs(progress: readonly string[]): number {
  const slots = new Set<string>()
  for (const key of progress) {
    const match = /^(?:光玉 |orb:)([1-9]|1[0-3])$/.exec(key)
    if (match) slots.add(match[1])
  }
  return slots.size
}

export function setOrbCount(progress: readonly string[], count: number): string[] {
  const next = progress.filter((key) => !key.startsWith(ORB_PROGRESS_PREFIX) && !key.startsWith('orb:'))
  const target = Number.isFinite(count) ? Math.max(0, Math.min(MAX_ORBS, Math.trunc(count))) : 0
  for (let i = 1; i <= target; i++) next.push(ORB_PROGRESS_PREFIX + i)
  return next
}

export function derivedOrbCount(progress: readonly string[], sources: ReadonlySet<string>): number {
  let count = progress.includes(plannerClearKey(32)) ? -1 : 0
  for (const key of sources) if (progress.includes(key)) count++
  return Math.max(0, Math.min(MAX_ORBS, count))
}

export function setSchoolClears(old: string[], marked: boolean, sources: ReadonlySet<string>): string[] {
  const school = AFTER_STORY_CLEAR_FLAGS.map(plannerClearKey)
  const next = old.filter(key => !school.includes(key))
  if (marked) next.push(...school)
  return countOrbs(old) === derivedOrbCount(old, sources) ? setOrbCount(next, derivedOrbCount(next, sources)) : next
}

export function toggleProgressMark(old: string[], key: string, sources: ReadonlySet<string>): string[] {
  const next = old.includes(key) ? old.filter(item => item !== key) : [...old, key]
  if (!sources.has(key) && key !== plannerClearKey(32)) return next
  // A different held count may come from a save or a manual adjustment.
  if (countOrbs(old) !== derivedOrbCount(old, sources)) return next
  return setOrbCount(next, derivedOrbCount(next, sources))
}

export function isSaveFileName(name: string): boolean {
  return /\.sav$/i.test(name)
}

export type SaveSyncSummary = {
  orbsBefore: number
  orbsAfter?: number
  orbsChanged: boolean
  clearedTotal?: number
  schoolClearsCount?: number
  clearsChanged: boolean
  targetsChanged: boolean
  verifiedTargets: number
  clearedTargetIds: string[]
  addedEvents: string[]
  anyChange: boolean
}

export function summarizeSaveSync(
  before: readonly string[],
  after: readonly string[],
  imported: SaveReport['import'],
  schoolBefore?: Record<string, string | null>,
): SaveSyncSummary {
  const orbsBefore = countOrbs(before)
  const orbsAfter = imported.orbs
  const orbsChanged = imported.orbs !== undefined && orbsBefore !== orbsAfter
  const beforeClears = new Set(PLANNER_CLEAR_FLAGS.filter((flag) => before.includes(plannerClearKey(flag))))
  const afterClears = new Set(PLANNER_CLEAR_FLAGS.filter((flag) => after.includes(plannerClearKey(flag))))
  const clearsChanged =
    beforeClears.size !== afterClears.size ||
    [...beforeClears].some((flag) => !afterClears.has(flag))
  const verified = new Map(imported.clears?.map(({ flag, cleared }) => [flag, cleared]))
  const total = (flags: number[]) => flags.every(flag => verified.has(flag))
    ? flags.filter(flag => verified.get(flag)).length : undefined
  const clearedTotal = total(PLANNER_CLEAR_FLAGS)
  const schoolClearsCount = total(AFTER_STORY_CLEAR_FLAGS)
  const targetsChanged = imported.targets?.some(({ id }) => before.includes(id) !== after.includes(id)) ?? false
  const schoolChanged = Object.entries(imported.schoolHistory ?? {}).some(([id, answer]) => schoolBefore?.[id] !== answer)
  const addedEvents = imported.events.filter((event) => !before.includes(event))
  return {
    orbsBefore,
    orbsAfter,
    orbsChanged,
    clearedTotal,
    schoolClearsCount,
    clearsChanged,
    addedEvents,
    targetsChanged,
    verifiedTargets: imported.targets?.length ?? 0,
    clearedTargetIds: imported.targets?.filter(target => target.cleared).map(target => target.id) ?? [],
    anyChange: targetsChanged || schoolChanged || orbsChanged || clearsChanged || addedEvents.length > 0,
  }
}

export function isFreshSave(report: SaveReport): boolean {
  return report.kind === 'global' && report.import.orbs === 0 &&
    report.import.clears?.length === PLANNER_CLEAR_FLAGS.length &&
    !report.import.targets?.some(entry => entry.cleared) &&
    report.import.clears.every(entry => !entry.cleared) &&
    ['master', 'hit64'].every(key => report.facts.some(fact => fact.key === key && fact.value === 'false'))
}

export function applySaveImport(
  current: string[],
  imported: SaveReport['import'],
): string[] {
  // A verified G[0] is the current count, so it replaces the count exactly,
  // including a lower value after the game spends an orb. The five extra
  // targets share their completion keys with the chart's visited marks.
  if (imported.inspectOnly) return [...current]
  const knownClears = new Set(imported.clears?.map(entry => plannerClearKey(entry.flag)))
  for (const { id } of imported.targets ?? []) knownClears.add(id)
  const retained = current.filter(key => !knownClears.has(key))
  const next = imported.orbs === undefined ? retained : setOrbCount(retained, imported.orbs)
  for (const { flag, cleared } of imported.clears ?? []) {
    if (cleared) next.push(plannerClearKey(flag))
  }
  for (const { id, cleared } of imported.targets ?? []) if (cleared) next.push(id)
  for (const event of imported.events) {
    if (!next.includes(event)) next.push(event)
  }
  return next
}

export function slotSectionId(scene: string) {
  const day = /^seen04(\d{2})$/.exec(scene)?.[1]
  return day ? 'public/apr-' + day : undefined
}

export function parseSaveFolder(files: { name: string; bytes: Uint8Array }[]) {
  let global: SaveReport | undefined
  let globalName: string | undefined
  let hasReadSav = false
  let count = 0
  const slots = []
  for (const { name, bytes } of files) {
    if (!isSaveFileName(name)) continue
    count++
    if (name.toLowerCase() === 'read.sav') {
      hasReadSav = true
      continue
    }
    let parsed
    try {
      parsed = parseSaveBuffer(bytes)
    } catch (error) {
      if (error instanceof SaveFormatError) continue
      throw error
    }
    if (parsed.kind === 'global') {
      if (!global || name.toLowerCase() === 'global.sav') {
        global = describeSave(parsed)
        globalName = name
      }
    } else {
      const t = parsed.savedAt
      slots.push({
        fileName: name, savedAt: formatSavedAt(parsed), title: parsed.title, scene: parsed.scene,
        slotSectionId: slotSectionId(parsed.scene),
        timestamp: Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second, t.millisecond),
      })
    }
  }
  if (!global && !slots.length) throw new SaveFormatError('No supported saves.')
  slots.sort((a, b) => b.timestamp - a.timestamp)
  return { global, globalName, slots, count, hasReadSav }
}
