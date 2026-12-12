import type { ChapterContent, ChapterGroup, ChapterItem, ChapterPart } from './chapter-types'
import { loadMenuTable, loadNodeIndex, loadSection } from './data'
import { coreValue, kindLabel, loadUi, m, routeLabel, type Lang } from './i18n'
import { menuHasVisibleDetails, type SteamMenu } from './localize-guide'
import { manifest, routeEntry, sectionExists } from './manifest'
import { buildOptionAttribution } from './option-events'
import { canonicalUrl, chapterPath, localizedPath, markdownPath } from './public-pages'
import type { CommentSelectSegment, GraphNode, Section } from './types'

const plain = (text: string) => [{ text }]
const item = (text: string): ChapterItem => ({ parts: plain(text) })

export async function loadChapter(sectionId: string, lang: Lang) {
  if (!sectionExists(sectionId)) return
  const [section, menus, index] = await Promise.all([
    loadSection(sectionId, lang),
    loadMenuTable(lang),
    loadNodeIndex(lang),
    loadUi(lang),
  ])
  if (!section) throw new Error('Missing published chapter: ' + sectionId)
  return { section, content: buildChapter(section, lang, menus, index) }
}

function buildChapter(
  section: Section,
  lang: Lang,
  table: Awaited<ReturnType<typeof loadMenuTable>>,
  index: Awaited<ReturnType<typeof loadNodeIndex>>,
): ChapterContent {
  const locale = { locale: lang }
  const { sectionId } = section
  const attribution = buildOptionAttribution(section)
  const outgoing = new Map<string, { to: string; variant: boolean }[]>()
  for (const { from, to, source } of section.edges) {
    // Retries have their own labeled jumps. Variant-only edges retain separate scope.
    if (source === 'retry') continue
    const targets = outgoing.get(from) ?? []
    targets.push({ to, variant: source === 'variant' })
    outgoing.set(from, targets)
  }
  const ownedMenus = new Map<string, SteamMenu[]>()
  for (const menu of table.menus) {
    if (index.get(menu.parentId)?.sectionId !== sectionId || !menuHasVisibleDetails(menu)) continue
    const list = ownedMenus.get(menu.parentId) ?? []
    list.push(menu)
    ownedMenus.set(menu.parentId, list)
  }

  function nodeLink(target: { sectionId: string; nodeId: string }, text?: string): ChapterPart {
    return {
      nodeId: target.nodeId,
      text: text ?? index.get(target.nodeId)?.text ?? target.nodeId,
      href: canonicalUrl(lang, chapterPath(target.sectionId)) + '#' + encodeURIComponent(target.nodeId),
    }
  }
  function localLink(nodeId: string, text?: string): ChapterPart {
    return nodeLink({ sectionId, nodeId }, text)
  }
  function commentParts(segments: CommentSelectSegment[]): ChapterPart[] {
    return segments.map(segment => {
      if (segment.kind !== 'ref') return { text: segment.text }
      if (segment.ref.kind === 'node') return nodeLink(segment.ref, segment.text)
      const target = routeEntry(segment.ref.routeId)
      return {
        text: segment.text,
        href: target ? canonicalUrl(lang, chapterPath(target)) : undefined,
      }
    })
  }
  function makeMenu(menu: SteamMenu, label: string): ChapterGroup[] {
    const choices = [...menu.choices].sort((a, b) => a.index - b.index).map(choice => {
      const target = choice.nodeId ? index.get(choice.nodeId) : undefined
      const parts = target && choice.nodeId
        ? [nodeLink({ sectionId: target.sectionId, nodeId: choice.nodeId }, choice.text)]
        : plain(choice.text)
      const outcome = choice.outcome
      if (outcome) {
        parts.push({ text: ' — ' + outcome.text })
        if (outcome.kind === 'retry' || outcome.kind === 'conditional-retry') {
          const parent = index.get(menu.parentId)
          if (parent) {
            const label = outcome.kind === 'retry' ? m.ui_retry_menu : m.ui_conditional_retry
            parts.push(
              { text: ' (' },
              nodeLink({ sectionId: parent.sectionId, nodeId: menu.parentId }, label({}, locale)),
              { text: ')' },
            )
          }
        }
      }
      return { parts }
    })
    const groups: ChapterGroup[] = [{ label, note: [menu.prompt, menu.note].filter(Boolean).join(' ') || undefined, ordered: true, items: choices }]
    if (menu.variants?.length) {
      groups.push({
        label: m.ui_variants_title({}, locale),
        items: [
          item(menu.variantNote ?? m.ui_variant_reference({}, locale)),
          ...menu.variants.map(variant => ({
            parts: plain(variant.partner + (variant.active ? ' · ' + m.ui_variant_active({}, locale) : '')),
            groups: [{
              label: '',
              ordered: true,
              items: [...variant.choices].sort((a, b) => a.index - b.index).map(choice => item(choice.text)),
            }],
          })),
        ],
      })
    }
    return groups
  }
  function events(flags: boolean[], note: string): string[] {
    const marks = (manifest.assets?.eventMarks ?? []).filter((_, i) => flags[i])
    return [...marks.map(mark => coreValue(lang, 'event.' + mark + '.label', mark)), note].filter(Boolean)
  }

  function groupsFor(node: GraphNode): ChapterGroup[] {
    const groups: ChapterGroup[] = []
    if (node.conditionRef) {
      groups.push({ label: m.ui_condition_source({}, locale), items: [{ parts: [nodeLink(node.conditionRef)] }] })
    }
    const targets = outgoing.get(node.id)
    if (targets?.length) {
      groups.push({
        label: m.ui_chapter_branches({}, locale),
        items: targets.map(({ to, variant }) => ({
          parts: variant
            ? [{ text: m.ui_chapter_variant_branch({}, locale) + ' · ' }, localLink(to)]
            : [localLink(to)],
        })),
      })
    }
    if (node.jumps.length) {
      const labels = {
        retry: m.ui_chapter_retry,
        menuReturn: m.ui_chapter_return,
        transition: m.ui_chapter_transition,
      }
      groups.push({
        label: m.ui_chapter_jumps({}, locale),
        items: node.jumps.filter(jump => sectionExists(jump.target.sectionId)).map(jump => ({
          parts: [{ text: labels[jump.kind]({}, locale) + ' · ' }, nodeLink(jump.target)],
        })),
      })
    }

    const badgeLabels = { enter: m.ui_badge_enter_desc, exit: m.ui_badge_exit_desc, untrigger: m.ui_badge_untrigger_desc }
    if (node.routeBadges.length) {
      groups.push({
        label: m.ui_routes({}, locale),
        items: node.routeBadges.map(badge => {
          const label = badgeLabels[badge.effect as keyof typeof badgeLabels]
          const parts: ChapterPart[] = [{ text: badge.label, badgeKey: badge.key }]
          if (label) parts.push({ text: ' · ' + label({}, locale) })
          return { parts }
        }),
      })
    }
    for (const optionGroup of attribution.pathGroupsByParent.get(node.id) ?? []) {
      const choices = optionGroup.choices.map(choice => ({
        parts: choice.ref ? [nodeLink(choice.ref, choice.text)] : plain(choice.text),
      }))
      groups.push({
        label: m.ui_choice_path({}, locale),
        ordered: true,
        items: choices,
      })
      const affected = events(optionGroup.events, optionGroup.eventNote)
      if (affected.length) groups.push({ label: m.ui_affected_events({}, locale), items: affected.map(item) })
    }
    const affected = (attribution.attributedGroupsByNode.get(node.id) ?? [])
      .flatMap(group => events(group.events, group.eventNote))
    if (node.comment && !node.comment.optionGroups.length) {
      affected.push(...events(node.comment.events, node.comment.eventNote))
    }
    if (affected.length) groups.push({ label: m.ui_affected_events({}, locale), items: affected.map(item) })
    const menus = ownedMenus.get(node.id) ?? []
    for (const historical of [false, true]) {
      const label = historical ? m.ui_historical_menu_title : m.ui_game_menu_title
      for (const menu of menus.filter(menu => (menu.role !== 'live-choice') === historical)) {
        groups.push(...makeMenu(menu, label({}, locale)))
      }
    }
    const refs = table.nodes[node.id]?.menuRefs
    if (refs?.length) {
      const referenced = table.menus.filter(menu => menu.role === 'live-choice' && refs.includes(menu.scriptMenuId))
      for (const menu of referenced) groups.push(...makeMenu(menu, m.ui_referenced_menu_title({}, locale)))
    }
    return groups.filter(group => group.items.length > 0)
  }

  return {
    lang,
    sectionId,
    title: section.title,
    route: routeLabel(lang, section.route),
    source: canonicalUrl(lang, chapterPath(sectionId)),
    markdown: localizedPath(lang, markdownPath(sectionId)),
    nodes: section.nodes.filter(node => node.visibility !== 'hidden').map(node => {
      const c = node.comment
      const notes = [
        ...(node.asideNotes ?? []),
        table.nodes[node.id]?.scriptNote,
        c?.summary,
      ].filter((text): text is string => !!text).map(plain)
      for (const rule of c?.rules ?? []) {
        const parts = commentParts(rule.segments)
        if (rule.date) parts.unshift({ text: rule.date + ' · ' })
        notes.push(parts)
      }
      if (c?.selectSegments.length) notes.push(commentParts(c.selectSegments))
      if (c?.caution) notes.push(c.cautionSegments ? commentParts(c.cautionSegments) : plain(c.caution))
      return { id: node.id, title: node.text, kind: kindLabel(lang, node.kind), notes, groups: groupsFor(node) }
    }),
  }
}
