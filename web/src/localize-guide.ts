import { boundMenus, type BoundMenu, type MenuTable } from './menu-table.ts'
import type { CommentSelectRef, GraphNode, NeutralComment, NeutralSection, Section } from './types.ts'
import { resolveChoiceLabel, resolveChoiceRefText, resolveCommentTitle, resolveNodeLabel } from './choice-ref.ts'
import { parseSelectTemplate } from './comment-template.ts'

export type SteamOutcome = {
  text: string
  kind: 'advance' | 'retry' | 'conditional-retry' | 'exit'
}
export type SteamChoice = {
  text: string
  nodeId?: string | null
  serial?: string | null
  index: number
  extra?: boolean
  outcome?: SteamOutcome | null
}
export type SteamMenuVariant = {
  id: string
  partner: string
  active: boolean
  choices: {
    serial?: string | null
    text: string
    index: number
    nodeId?: string
    line?: number | null
  }[]
}
export type SteamMenu = {
  scriptMenuId: string
  parentId: string
  scene?: string | null
  menuLine?: number | null
  role: string
  prompt?: string
  note?: string | null
  variants?: SteamMenuVariant[] | null
  variantNote?: string | null
  choices: SteamChoice[]
}
export type SteamMenus = {
  nodes: Record<string, { scriptNote?: string | null; menuRefs?: string[] }>
  menus: SteamMenu[]
}

export function menuHasVisibleDetails(menu: SteamMenu): boolean {
  return menu.choices.length > 0 || !!menu.note || !!menu.variants?.length
}

function text(values: Record<string, string>, id: string, fallback = ''): string {
  return values[id] ?? fallback
}

export function liveChoiceNodes(table: MenuTable) {
  return new Set(table.bindings.filter(binding => binding.role === 'live-choice')
    .flatMap(binding => binding.choiceNodes))
}

export function optionStyle(section: NeutralSection, id: string, choices: ReadonlySet<string | null>) {
  if (choices.has(id)) return undefined
  return section.clearAwards?.some(award => award.cardId === id) &&
    !section.lightOutcomes?.some(cost => cost.cardId === id) ? 'orb' : 'event'
}

export type CommentContext = {
  nodeIndex?: ReadonlyMap<string, { text: string }>
  routeText?: (routeId: string) => string
  core?: Readonly<Record<string, string>>
  sharedRules?: ReadonlyMap<string, NonNullable<GraphNode['comment']>['rules']>
}

function selectRefText(ref: CommentSelectRef, context: CommentContext): string {
  if (ref.kind === 'node') return resolveNodeLabel(context.nodeIndex, ref) ?? ''
  return context.routeText?.(ref.routeId) ?? ref.routeId
}

export function localizeComment(
  comment: NeutralComment | undefined,
  values: Record<string, string>,
  context: CommentContext = {},
  nodeText = '',
): GraphNode['comment'] {
  if (!comment) return undefined
  const refs = comment.selectRefs ?? []
  const resolve = (ref: CommentSelectRef) => selectRefText(ref, context)
  const caution = text(values, comment.cautionId)
  return {
    number: comment.number,
    title: resolveCommentTitle(values, comment, nodeText),
    summary: text(values, comment.summaryId),
    caution,
    cautionSegments: /\{\d+\}/.test(caution) ? parseSelectTemplate(caution, refs, resolve) : undefined,
    selectSegments: comment.selectId ? parseSelectTemplate(text(values, comment.selectId), refs, resolve) : [],
    rules: comment.sharedFrom ? context.sharedRules?.get(comment.sharedFrom) : comment.rules?.map(({ kind, date, textId }) => ({
      kind, date, segments: parseSelectTemplate(text(values, textId), refs, resolve),
    })),
    events: comment.events,
    eventNote: text(values, comment.eventNoteId),
    sharedFrom: comment.sharedFrom,
    optionGroups: comment.optionGroups.map((group) => ({
      choices: group.choices.map((choice) => ({
        // A linked path chip reads the canonical option label; only the
        // manual legend sample keeps plain example text.
        text: choice.choiceRef
          ? (resolveNodeLabel(context.nodeIndex, choice.choiceRef) ?? '')
          : text(values, choice.textId ?? ''),
        style: choice.style,
        ref: choice.choiceRef,
      })),
      events: group.events,
      eventNote: text(values, group.eventNoteId),
    })),
  }
}

export function localizeSection(
  section: NeutralSection,
  values: Record<string, string>,
  context: CommentContext & { choices?: ReadonlySet<string | null> } = {},
): Section {
  const core = context.core ?? {}
  return {
    sectionId: section.sectionId,
    route: section.route,
    title: text(core, 'section.' + section.sectionId + '.title', section.sectionId),
    subtitle: section.subtitle,
    nodes: section.nodes.map((node) => {
      // Linked historical branches read the canonical choice from the active
      // locale's node index instead of keeping a second copy of the wording.
      const nodeText = node.choiceRef
        ? (context.nodeIndex ? (resolveChoiceRefText(context.nodeIndex, node) ?? '') : '')
        : text(values, node.textId)
      return {
        ...node,
        optionStyle: node.kind === 'option' && context.choices
          ? optionStyle(section, node.id, context.choices) : undefined,
        text: nodeText,
        asideNotes: node.asideNoteIds.map((id) => text(values, id)).filter(Boolean),
        routeBadges: node.routeBadges.map((badge) => ({
          side: badge.side,
          effect: badge.effect,
          key: badge.key,
          label: text(core, 'badge.' + badge.key + '.label'),
        })),
        comment: localizeComment(node.comment, values, context, nodeText),
      }
    }),
    edges: section.edges,
    subgraphs: section.subgraphs.map((subgraph) => ({
      boardId: subgraph.boardId,
      members: subgraph.members,
      label: text(values, subgraph.labelId) || undefined,
    })),
  }
}

export function routeTextResolver(core: Readonly<Record<string, string>>): (routeId: string) => string {
  const pattern = core.ui_route_enter ?? '{route}'
  return (routeId) =>
    pattern.replace(
      '{route}',
      core['route.' + routeId + '.title'] ?? core['route.' + routeId + '.label'] ?? routeId,
    )
}

function localizeMenu(
  menu: BoundMenu,
  values: Record<string, string>,
  nodeIndex: ReadonlyMap<string, { text: string }> | undefined,
): SteamMenu {
  return {
    scriptMenuId: menu.scriptMenuId,
    parentId: menu.parentId,
    scene: menu.scene,
    menuLine: menu.menuLine,
    role: menu.role,
    prompt: menu.promptId ? text(values, menu.promptId) : undefined,
    note: menu.noteId ? text(values, menu.noteId) : null,
    variantNote: menu.variantNoteId ? text(values, menu.variantNoteId) : null,
    variants: menu.variants
      ? menu.variants.map((variant) => ({
          id: variant.id,
          partner: text(values, variant.partnerId),
          active: variant.active,
          choices: variant.choices.map((choice) => ({
            serial: choice.serial,
            index: choice.index,
            line: choice.line,
            // The drawn lineup has option cards. Other lineups join their successors directly.
            nodeId: variant.active ? menu.choiceNodes[choice.index] ?? undefined
              : menu.parentId === 'nagisa_1630' ? ['nagisa_1660', 'nagisa_1720'][choice.index] : undefined,
            text: resolveChoiceLabel(values, nodeIndex, choice) ?? '',
          })),
        }))
      : null,
    choices: menu.choices.map((choice) => ({
      nodeId: choice.nodeId ?? (menu.parentId === 'fuuko_0190' && choice.outcome?.kind === 'exit'
        ? 'fuuko_0220' : undefined),
      serial: choice.serial,
      index: choice.index,
      extra: choice.extra,
      text: resolveChoiceLabel(values, nodeIndex, choice) ?? '',
      outcome: choice.outcome
        ? {
            kind: choice.outcome.kind,
            text: text(values, choice.outcome.textId),
          }
        : null,
    })),
  }
}

export function localizeMenus(
  table: MenuTable,
  values: Record<string, string>,
  nodeIndex: ReadonlyMap<string, { text: string }> | undefined,
): SteamMenus {
  return {
    nodes: Object.fromEntries(
      Object.entries(table.nodes).map(([id, node]) => [
        id,
        {
          ...node,
          scriptNote: node.scriptNoteId ? text(values, node.scriptNoteId) : null,
        },
      ]),
    ),
    menus: boundMenus(table).map(menu => localizeMenu(menu, values, nodeIndex)),
  }
}
