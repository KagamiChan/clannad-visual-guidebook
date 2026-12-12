import { useMemo } from 'react'
import { ArrowUpRight, Circle, Minus, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { CommentBody, OptionEventSection } from './comment-body'
import { GameMenu, outcomeKind } from './game-menu'
import { getEndingMeta, maskNodeTitle } from './ending-meta'
import { coreValue, m, routeLabel, type Lang } from './i18n'
import { manifest } from './manifest'
import { buildOptionAttribution } from './option-events'
import { showAdditionalSkipBadge, type GraphNode, type Section } from './types'
import type { ChapterContent } from './chapter-types'
import type { SteamMenus } from './data'
import type { NodeRef } from './choice-ref'

const sectionLookup = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map(
      (s) =>
        [
          s.sectionId,
          { routeId: r.id, routeCount: r.sections.length },
        ] as const,
    ),
  ),
)

export function jumpTargetTitle(sectionId: string, lang: Lang) {
  const info = sectionLookup.get(sectionId)
  if (!info) return sectionId
  if (info.routeCount === 1) return routeLabel(lang, info.routeId)
  return coreValue(lang, 'section.' + sectionId + '.title', sectionId)
}

type Props = {
  data: Section
  chapter?: ChapterContent
  chapterHeading: string
  node: GraphNode
  lang: Lang
  steamMenus?: SteamMenus | null
  nodeIndex: ReadonlyMap<string, { sectionId: string; text: string }>
  spoilerShield: boolean
  jumpToNode: (section: string, id: string) => void
  navigateNode: (id: string) => void
  planFromHere?: () => void
}

const action = 'rounded-lg border border-[var(--border-soft)] bg-white px-3 py-2 text-left text-sm font-medium text-[var(--accent-sky-deep)] hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]'

export function NodeDetailPanel({
  data, chapter, chapterHeading, node: n, lang, steamMenus, nodeIndex,
  spoilerShield, jumpToNode, navigateNode, planFromHere,
}: Props) {
  const locale = { locale: lang }
  const { sectionId } = data
  const title = maskNodeTitle(n.id, n.text, lang, spoilerShield)
  const ending = getEndingMeta(n.id, lang)
  const attribution = useMemo(() => buildOptionAttribution(data), [data])
  const attributedOptionGroups = attribution.attributedGroupsByNode.get(n.id) ?? []
  const c = n.comment
  const parentCondition = useMemo(() => {
    const parents = data.edges.filter((edge) => edge.to === n.id).map((edge) => edge.from)
    if (parents.length !== 1) return undefined
    const parent = data.nodes.find((node) => node.id === parents[0])
    return parent?.kind === 'condition' ? parent : undefined
  }, [n, data])
  const choiceRef = n.choiceRef
  const activeConditionRef = n.conditionRef ?? parentCondition?.conditionRef
  const sourceOwner = n.conditionRef ? n : parentCondition
  const sourceLabel = chapter?.nodes.find(node => node.id === sourceOwner?.id)?.groups.find(group => group.kind === 'source')?.label
  const selectedSteam = steamMenus?.nodes[n.id]
  const scriptNoteText = selectedSteam?.scriptNote || ''
  const referencedMenus = useMemo(() => {
    const refs = selectedSteam?.menuRefs
    if (!steamMenus || !refs?.length) return []
    const wanted = new Set(refs)
    return steamMenus.menus.filter(
      (menu) => menu.role === 'live-choice' && wanted.has(menu.scriptMenuId),
    )
  }, [steamMenus, selectedSteam])
  const selectedMenus = useMemo(
    () => (steamMenus?.menus ?? []).filter((menu) => menu.parentId === n.id),
    [n, steamMenus],
  )
  const order = selectedMenus.flatMap(menu => menu.choices.map(choice => choice.nodeId))
  const pathOptionGroups = [...(attribution.pathGroupsByParent.get(n.id) ?? [])]
  if (pathOptionGroups.every(group => group.choices.length === 1)) {
    pathOptionGroups.sort((a, b) => order.indexOf(a.choices[0].ref?.nodeId) - order.indexOf(b.choices[0].ref?.nodeId))
  }
  const destination = (id: string, exit: boolean) => {
    const dest = nodeIndex.get(id)
    if (!dest) return m.ui_choice_target({}, locale)
    const title = maskNodeTitle(id, dest.text, lang, spoilerShield)
    if (exit) return m.ui_continue_to({}, locale) + ' · ' + title
    return dest.sectionId === sectionId ? m.ui_choice_target({}, locale)
      : m.ui_go_to({ target: jumpTargetTitle(dest.sectionId, lang) + ' · ' + title }, locale)
  }
  const parentRetry = useMemo(() => {
    for (const menu of steamMenus?.menus ?? []) {
      const choice = menu.choices.find(item => item.nodeId === n.id)
      if (!choice) continue
      const kind = outcomeKind(choice)
      if (kind === 'retry' || kind === 'conditional-retry') return { menu, kind, trigger: choice.outcome?.text }
    }
  }, [n.id, steamMenus])

  function sourceLink(label: string, ref: NodeRef, text = nodeIndex.get(ref.nodeId)?.text || ref.nodeId) {
    return (
      <button type="button" onClick={() => jumpToNode(ref.sectionId, ref.nodeId)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] px-3 py-2 text-left hover:border-[var(--accent-sky-border)]">
        <span className="min-w-0">
          <span className="block text-xs text-[var(--ink-secondary)]">
            {label} · {jumpTargetTitle(ref.sectionId, lang)}
          </span>
          <span className="block text-sm font-medium">{maskNodeTitle(ref.nodeId, text, lang, spoilerShield)}</span>
        </span>
        <ArrowUpRight size={15} className="shrink-0 text-[var(--accent-sky-deep)]" aria-hidden />
      </button>
    )
  }

  return (
    <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere] [&>div:empty]:hidden">
      <header>
        <small className="drawer-eyebrow text-xs font-medium text-[var(--ink-muted)]">
          {chapterHeading}{c?.number && <> · {m.ui_note_label({ number: c.number }, locale)}</>}
        </small>
        <h2 className="drawer-title mt-1 text-xl leading-snug font-semibold text-[var(--ink-primary)]">
          {title}
        </h2>
        {c?.title && c.title !== n.text && c.title !== title && (
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">{c.title}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
          {showAdditionalSkipBadge(n) && (
            <Badge variant="untrigger" title={m.ui_includes_skipped({}, locale)}>
              <Circle size={8} strokeWidth={2.4} aria-hidden />
              {m.ui_includes_skipped({}, locale)}
            </Badge>
          )}
          {n.routeBadges.map((badge, index) => {
            const variant = badge.effect === 'enter' || badge.effect === 'exit' ? badge.effect : 'untrigger'
            const Icon = { enter: Plus, exit: Minus, untrigger: Circle }[variant]
            const fallback = { enter: m.ui_enter, exit: m.ui_exit, untrigger: m.ui_untrigger }[variant]
            return (
              <Badge key={index} variant={variant}>
                <Icon size={variant === 'untrigger' ? 8 : 10} strokeWidth={2.6} aria-hidden />
                {badge.key === 'ushio' && spoilerShield
                  ? m.ui_spoiler_hidden_character({}, locale) : badge.label || fallback({}, locale)}
              </Badge>
            )
          })}
          {ending?.safeTag && <Badge className="whitespace-normal">{ending.safeTag}</Badge>}
        </div>
      </header>

      <div className="grid gap-2 [&>*]:my-0">
        {selectedMenus.length > 0 && (
          <GameMenu
            menus={selectedMenus}
            lang={lang}
            onNavigate={navigateNode}
            destination={destination}
          />
        )}
        {referencedMenus.length > 0 && (
          <GameMenu
            mode="referenced"
            menus={referencedMenus}
            lang={lang}
            onNavigate={navigateNode}
            destination={destination}
          />
        )}
        {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
          <p className="referenced-missing my-3 rounded-lg border border-dashed border-[#dcc99c] bg-[#fffcf2] px-2.5 py-2 text-[0.78rem] text-[#6d5426]">
            {m.ui_referenced_menu_missing({}, locale)}{' '}
            <code>{selectedSteam.menuRefs.join(', ')}</code>
          </p>
        )}
        {parentCondition && sourceLink(m.ui_condition_branch_of({}, locale),
          { sectionId, nodeId: parentCondition.id }, parentCondition.text)}
        {choiceRef && sourceLink(m.ui_condition_source({}, locale), choiceRef)}
        {activeConditionRef && activeConditionRef.nodeId !== choiceRef?.nodeId &&
          sourceLink(sourceLabel ?? m.ui_condition_source({}, locale), activeConditionRef)}
        {!spoilerShield && ending?.spoilerNote && (
          <p className="ending-meta-box rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] px-3 py-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {ending.spoilerNote}
          </p>
        )}
      </div>

      <div className="grid gap-3 text-sm leading-relaxed text-[var(--ink-secondary)] [&>*]:my-0">
        {c?.number && <CommentBody comment={c} lang={lang} optionGroups={pathOptionGroups} />}
        {attributedOptionGroups.length > 0 && <OptionEventSection groups={attributedOptionGroups} lang={lang} />}
        {scriptNoteText && <p className="script-note whitespace-pre-line">{scriptNoteText}</p>}
        {n.asideNotes?.map(note => <p key={note} className="whitespace-pre-line">{note}</p>)}
      </div>

      <div className="grid gap-2 border-t border-[var(--border-soft)] pt-3">
        {n.jumps.filter(j => j.target.nodeId !== parentRetry?.menu.parentId).map(({ kind, target }) => {
          const section = jumpTargetTitle(target.sectionId, lang)
          const text = maskNodeTitle(target.nodeId, nodeIndex.get(target.nodeId)?.text || '', lang, spoilerShield)
          const label = kind === 'menuReturn' ? text : text && text !== section ? text + ' · ' + section : section
          return (
            <button key={kind + target.nodeId} type="button"
              className={(kind === 'menuReturn' ? 'replay ' : 'jump ') + action}
              onClick={() => jumpToNode(target.sectionId, target.nodeId)}>
              {kind === 'transition' ? m.ui_continue_to({}, locale) : m.ui_replay_from({}, locale)} · {label}
            </button>
          )
        })}
        {parentRetry && (
          <button type="button" className={'retry-parent ' + action}
            onClick={() => jumpToNode(sectionId, parentRetry.menu.parentId)}>
            {parentRetry.kind === 'conditional-retry'
              ? m.ui_conditional_retry({}, locale)
              : m.ui_retry_menu({}, locale)} · {parentRetry.trigger}
          </button>
        )}
        {n.jumps.some(jump => jump.kind !== 'transition') &&
          data.edges.filter(edge => edge.from === n.id && edge.source !== 'retry').map(({ to }) => (
            <button type="button" key={to} className={'continue ' + action} onClick={() => navigateNode(to)}>
              {destination(to, true)}
            </button>
          ))}
        {planFromHere && (
          <button type="button" data-start-plan className={action} onClick={planFromHere}>
            {m.ui_plan_start_here({}, locale)}
          </button>
        )}
      </div>
    </div>
  )
}
