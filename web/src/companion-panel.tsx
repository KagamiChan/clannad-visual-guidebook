import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAtom } from 'jotai'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Eye,
  ListChecks,
  LockKeyhole,
  Shield,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { loadNodeIndex } from './data'
import { getEndingMeta, isSpoilerMaskedTitle, maskNodeTitle } from './ending-meta'
import { coreValue, m, routeLabel, type Lang } from './i18n'
import { RouteIcon } from './icons'
import { manifest, sectionLink } from './manifest'
import { visitedCount as countVisits } from './progress'
import { ProgressPanel } from './progress-panel'
import { createPathPlanner, type Plan, type RunHistory } from './path-planner'
import type { Gate, HistoryGate, PlannerTarget, TargetKind } from './planner-types'
import {
  AFTER_STORY_CLEAR_FLAGS,
  PLANNER_CLEAR_FLAGS,
  countOrbs,
  derivedOrbCount,
  toggleProgressMark,
  plannerClearKey,
  type SaveReport,
  type SaveSyncSummary,
} from './save'
import {
  plannerChecklistAtom,
  plannerReplayAtom,
  type CompanionTab,
} from './state'
import plannerData from 'virtual:guide-planner-data.js'

export const pathPlanner = createPathPlanner(plannerData)
export const plannerTargets = plannerData.targets
export const plannerClears = plannerData.clears

export type LoadedSaveReport = SaveReport & {
  fileName: string
  sync?: SaveSyncSummary
}

const targetGroups = ['ending', 'orb', 'event'] as const
type TargetGroup = (typeof targetGroups)[number]

const sectionsByRoute = new Map(
  manifest.routes.map((route) => [route.id, new Set(route.sections.map((s) => s.sectionId))]),
)
const AFTER_STORY_CLEAR_SET = new Set(AFTER_STORY_CLEAR_FLAGS)
const AFTER_STORY_MILESTONE_FLAGS = PLANNER_CLEAR_FLAGS.filter(
  (flag) => flag !== 32 && !AFTER_STORY_CLEAR_SET.has(flag),
)

/** Maps Good Ending / event targets whose Steam clear flag lives on their orb or sibling node. */
const TARGET_CLEAR_FLAG: Record<string, number> = {
  tomoyo_0950: 3,
  fujibayashi_0680: 4,
  kotomi_0950: 5,
  after_story_0590: 7,
  sunohara_0560: 9,
  kappei_0270: 12,
  nagisa_1710: 15,
}

function completionKeys(target: PlannerTarget) {
  // The shared spend flag cannot establish which of the two branches was played.
  if (target.kind === 'event' && !target.eventKey) return [target.id]
  const keys = target.eventKey ? [target.eventKey] : []
  for (const flag of [target.flag, TARGET_CLEAR_FLAG[target.id]]) {
    if (flag !== undefined) keys.push(plannerClearKey(flag))
  }
  for (const [flag, id] of Object.entries(plannerClears)) {
    if (id === target.id) keys.push(plannerClearKey(Number(flag)))
  }
  return keys.length ? keys : [target.id]
}

const schoolOrder = [13, 31, 3, 5, 4, 6, 30, 12, 9, 2, 15, 1]
const orbKeys = new Set(
  plannerTargets.flatMap((item) =>
    item.kind === 'orb' && item.flag !== undefined ? [plannerClearKey(item.flag)] : [],
  ),
)

export function toggleProgress(old: string[], key: string) {
  return toggleProgressMark(old, key, orbKeys)
}

export function sameEra(id: string, target: string) {
  const from = pathPlanner.sectionOf(id)
  const to = pathPlanner.sectionOf(target)
  return Boolean(from && to && (from === 'after-story') === (to === 'after-story'))
}

export function buildActivePlan(
  id: string,
  progress: string[],
  history: RunHistory,
  replay: boolean,
) {
  const target = plannerTargets.find((item) => item.id === id)
  if (!replay && target && completionKeys(target).some((key) => progress.includes(key))) {
    return {
      status: 'collected',
      missing: [],
      path: [],
      choices: [],
      conditions: [],
    } satisfies Plan
  }
  return pathPlanner.plan(id, progress, history, replay)
}

const selectClass = 'w-full min-w-0'
const linkClass =
  'rounded text-left font-medium text-[var(--accent-sky-deep)] underline decoration-[var(--accent-sky-border)] underline-offset-2 [overflow-wrap:anywhere] hover:decoration-current'

function groupOf(target: PlannerTarget): TargetGroup {
  return target.kind === 'orb' || target.kind === 'event' ? target.kind : 'ending'
}

function TargetBadge({ kind, lang }: { kind: TargetKind; lang: Lang }) {
  const locale = { locale: lang }
  if (kind === 'true') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md border border-[#e7cb85] bg-[#fdf3d7] px-1.5 py-px text-[10px] font-bold tracking-wide text-[#8a580e]">
        {m.ui_companion_badge_true({}, locale)}
      </span>
    )
  }
  if (kind === 'good') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md border border-[#aad7be] bg-[#e9f8ef] px-1.5 py-px text-[10px] font-bold tracking-wide text-[#1c643e]">
        {m.ui_companion_badge_good({}, locale)}
      </span>
    )
  }
  if (kind === 'bad') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md border border-[#efc4cf] bg-[#fff1f4] px-1.5 py-px text-[10px] font-bold tracking-wide text-[#9c2a46]">
        {m.ui_companion_badge_bad({}, locale)}
      </span>
    )
  }
  if (kind === 'orb') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md border border-[#e7cb85] bg-[#fff9e8] px-1.5 py-px text-[10px] font-bold text-[#9c6510]">
        ✦
      </span>
    )
  }
  if (kind === 'event') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md border border-[#bdd9f0] bg-[#eaf4fc] px-1.5 py-px text-[10px] font-bold text-[#1b5386]">
        <span role="img" aria-label={m.ui_plan_event({}, locale)}>★</span>
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-md border border-[var(--border-soft)] bg-[#f3f6fa] px-1.5 py-px text-[10px] font-bold tracking-wide text-[var(--ink-secondary)]">
      {m.ui_companion_badge_ending({}, locale)}
    </span>
  )
}

export function CompanionPanel({
  lang,
  tab,
  onTabChange,
  focus,
  target,
  onTarget,
  plan: activePlan,
  progress,
  visitedCount,
  orbCount,
  onOrbCountChange,
  marks,
  onToggle,
  onResetProgress,
  history,
  onHistory,
  onJumpStep,
  overlay,
  onOverlay,
  spoilerShield,
  revealAfter = false,
  revealedSpoilers,
  onRevealSpoiler,
  saveBusy,
  saveError,
  saveReport,
  onImportSave,
  initialNodeIndex,
}: {
  lang: Lang
  tab: CompanionTab
  onTabChange: (next: CompanionTab) => void
  focus: string
  target: string
  onTarget: (id: string) => void
  plan?: Plan
  progress: string[]
  visitedCount: number
  orbCount: number
  onOrbCountChange: (next: number) => void
  marks: string[]
  onToggle: (key: string) => void
  onResetProgress: () => void
  history: RunHistory
  onHistory: (next: RunHistory) => void
  onJumpStep: (section: string, id: string) => void
  overlay: boolean
  onOverlay: (show: boolean) => void
  spoilerShield: boolean
  revealAfter?: boolean
  revealedSpoilers: ReadonlySet<string>
  onRevealSpoiler: (id: string) => void
  saveBusy: boolean
  saveError: boolean
  saveReport: LoadedSaveReport | null
  onImportSave: (file: File) => void | Promise<void>
  initialNodeIndex?: Map<string, { sectionId: string; text: string }>
}) {
  const locale = { locale: lang }
  const colon = lang === 'en' ? ': ' : '：'
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'good' | 'bad' | 'incomplete'>('all')
  const [labels, setLabels] = useState<
    { lang: Lang; index: Awaited<ReturnType<typeof loadNodeIndex>> } | undefined
  >(() => (initialNodeIndex ? { lang, index: initialNodeIndex } : undefined))
  const [error, setError] = useState(false)
  const [categoryTab, setCategoryTab] = useState<TargetGroup>('ending')
  const [checked, setChecked] = useAtom(plannerChecklistAtom)
  const [replayTarget, setReplayTarget] = useAtom(plannerReplayAtom)
  const showReplay = replayTarget === target && !!target

  const index = labels?.lang === lang ? labels.index : initialNodeIndex
  useEffect(() => {
    if (initialNodeIndex) return
    let current = true
    setError(false)
    loadNodeIndex(lang).then(
      (next) => {
        if (current) setLabels({ lang, index: next })
      },
      () => {
        if (current) setError(true)
      },
    )
    return () => {
      current = false
    }
  }, [lang, initialNodeIndex])

  const rawText = (id: string) => (index && index.get(id)?.text) || id
  const shieldFor = (id: string) =>
    spoilerShield && !(revealAfter && pathPlanner.sectionOf(id) === 'after-story')
  const displayTitle = (id: string) =>
    maskNodeTitle(id, rawText(id), lang, shieldFor(id), revealedSpoilers)
  const chapterTitle = (section: string) =>
    section.includes('/')
      ? coreValue(lang, 'section.' + section + '.title', section)
      : routeLabel(lang, section)
  const sourceLabel = (id: string) => {
    if (id === plannerClears[31]) return m.ui_plan_misae_orb({}, locale)
    if (id === plannerClears[15]) return m.ui_plan_koumura_orb({}, locale)
    if (id === plannerClears[30]) return m.ui_plan_yukine_orb({}, locale)
    return displayTitle(id)
  }
  const schoolLabel = (id: string) => {
    if (id === plannerClears[1]) return displayTitle(id)
    if ([31, 15, 30].some((flag) => plannerClears[flag] === id)) return sourceLabel(id)
    return routeLabel(lang, pathPlanner.sectionOf(id))
  }
  const scene = saveReport?.facts.find((fact) => fact.key === 'scene')?.value
  const day = scene && /^seen04(\d{2})$/.exec(scene)?.[1]
  const slotEntry =
    day &&
    plannerData.nodes.find(
      (node) => node.date && pathPlanner.sectionOf(node.id) === 'public/apr-' + day,
    )

  const derivedCount = derivedOrbCount(progress, orbKeys)
  const schoolClearsCount = AFTER_STORY_CLEAR_FLAGS.filter((flag) =>
    progress.includes(plannerClearKey(flag)),
  ).length

  const isTargetCompleted = useCallback(
    (item: PlannerTarget) => completionKeys(item).some((key) => progress.includes(key)),
    [progress],
  )

  const chosen = plannerTargets.find((item) => item.id === target)
  const group: TargetGroup = chosen ? groupOf(chosen) : categoryTab

  const choose = (id: string) => {
    const item = plannerTargets.find((entry) => entry.id === id)
    if (item) setCategoryTab(groupOf(item))
    else if (chosen) setCategoryTab(groupOf(chosen))
    setQuery('')
    setFilter('all')
    setChecked([])
    onTarget(id)
    if (id) onTabChange('plan')
  }

  const endingTargets = useMemo(
    () => plannerTargets.filter((item) => groupOf(item) === 'ending'),
    [],
  )
  const orbTargets = useMemo(() => plannerTargets.filter((item) => item.kind === 'orb'), [])
  const eventTargets = useMemo(() => plannerTargets.filter((item) => item.kind === 'event'), [])

  const targetsInGroup =
    group === 'orb' ? orbTargets : group === 'event' ? eventTargets : endingTargets

  const visibleTargets = targetsInGroup.filter((item) => {
    if (filter === 'good' && item.kind !== 'good' && item.kind !== 'true') return false
    if (filter === 'bad' && item.kind !== 'bad') return false
    if (filter === 'incomplete' && isTargetCompleted(item)) return false
    return [
      sourceLabel(item.id),
      chapterTitle(pathPlanner.sectionOf(item.id)),
      getEndingMeta(item.id, lang)?.safeTag,
    ].some((label) => label?.toLocaleLowerCase(lang).includes(query.trim().toLocaleLowerCase(lang)))
  })
  function pickerLabel(id: string) {
    const tag = getEndingMeta(id, lang)?.safeTag
    const label = sourceLabel(id) + (tag ? ' · ' + tag : '')
    const duplicates = targetsInGroup.filter(
      (item) =>
        sourceLabel(item.id) === sourceLabel(id) && getEndingMeta(item.id, lang)?.safeTag === tag,
    )
    return duplicates.length < 2
      ? label
      : label +
          ' · ' +
          chapterTitle(pathPlanner.sectionOf(id)) +
          ' (' +
          (duplicates.findIndex((item) => item.id === id) + 1) +
          ')'
  }

  const feasibleOrb = useCallback(
    (item: PlannerTarget) => {
      const plan = pathPlanner.plan(item.id, progress, { school: history.school })
      return plan.status !== 'unavailable' && plan.missing.every((gate) => gate.kind === 'history')
    },
    [progress, history.school],
  )

  const smartRecommendations = useMemo(() => {
    if (schoolClearsCount < AFTER_STORY_CLEAR_FLAGS.length) {
      const missingFlags = schoolOrder.filter((flag) => !progress.includes(plannerClearKey(flag)))
      const items = missingFlags
        .map((flag) => plannerTargets.find((t) => t.id === plannerData.clears[flag]))
        .filter((item): item is PlannerTarget => Boolean(item))
      return {
        mode: 'school' as const,
        left: missingFlags.length,
        items: items.slice(0, 3),
      }
    }
    if (orbCount < 13) {
      const remainingOrbs = orbTargets.filter(
        (item) => item.flag !== undefined && !progress.includes(plannerClearKey(item.flag)),
      )
      return {
        mode: 'orbs' as const,
        left: 13 - orbCount,
        items: remainingOrbs.filter(feasibleOrb).slice(0, 3),
      }
    }
    if (!progress.includes(plannerClearKey(43))) {
      const trueEnd = plannerTargets.find((item) => item.id === 'after_story_1740')
      return {
        mode: 'true' as const,
        left: 0,
        items: trueEnd ? [trueEnd] : [],
      }
    }
    const explore = ['after_story_1860', 'fuuko_0850', 'tomoyo_0520', 'sunohara_0570']
      .map((id) => plannerTargets.find((item) => item.id === id))
      .filter((item): item is PlannerTarget => Boolean(item && !isTargetCompleted(item)))
      .slice(0, 3)
    return { mode: 'explore' as const, left: 0, items: explore }
  }, [schoolClearsCount, orbCount, progress, orbTargets, isTargetCompleted, feasibleOrb])

  const jump = (id: string) => {
    const section = pathPlanner.sectionOf(id)
    if (!section) return null
    const url = sectionLink(section, lang)
    const href = '/' + url.params.lang + '/guide/' + section + '?node=' + encodeURIComponent(id)
    return (
      <a
        href={href}
        className={linkClass}
        data-plan-node={id}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
          event.preventDefault()
          onJumpStep(section, id)
        }}
      >
        {displayTitle(id)} <ArrowUpRight size={12} className="inline" aria-hidden="true" />
      </a>
    )
  }

  function historyInput({ key, school, accepts }: HistoryGate) {
    const scope = school ? 'school' : 'current'
    const options = plannerData.questions[key]
    const needed = accepts.map((id) =>
      id === null
        ? (options ? m.ui_plan_history_skip : m.ui_plan_history_no)({}, locale)
        : options
          ? displayTitle(id)
          : m.ui_plan_history_yes({}, locale),
    )
    return (
      <label className="block space-y-1" key={scope + ':' + key}>
        <span className="block font-semibold [overflow-wrap:anywhere]">{displayTitle(key)}</span>
        <small className="block text-emerald-800">
          {m.ui_plan_critical({}, locale)} · {needed.join(' / ')}
        </small>
        <NativeSelect
          className={selectClass}
          wrapperClassName={selectClass}
          value=""
          data-plan-history={key}
          onChange={(event) => {
            const current = { ...history[scope] }
            const selected = event.target.value
            if (selected) current[key] = selected === 'skip' ? null : selected
            else delete current[key]
            onHistory({ ...history, [scope]: current })
          }}
        >
          <option value="">{m.ui_plan_history_unknown({}, locale)}</option>
          {options ? (
            options.map((option) => (
              <option key={option} value={option}>
                {displayTitle(option)}
              </option>
            ))
          ) : (
            <option value={key}>{m.ui_plan_history_yes({}, locale)}</option>
          )}
          <option value="skip">
            {(options ? m.ui_plan_history_skip : m.ui_plan_history_no)({}, locale)}
          </option>
        </NativeSelect>
      </label>
    )
  }

  function missingRequirement(gate: Exclude<Gate, { kind: 'history' }>) {
    const pivot = (id: string, isOrb = false) => (
      <button
        type="button"
        aria-label={m.ui_plan_pivot({ target: displayTitle(id) }, locale)}
        className="shrink-0 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-900 transition-colors hover:bg-sky-200"
        onClick={() => {
          onHistory({ school: history.school })
          choose(id)
        }}
        data-plan-pivot={id}
      >
        {(isOrb ? m.ui_companion_get_orb : m.ui_plan_action)({}, locale)} →
      </button>
    )
    if (gate.kind === 'clear') {
      const id = plannerData.clears[gate.flag]
      const targetItem = plannerTargets.find((item) => item.id === id)
      return (
        <>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {gate.matches
              ? displayTitle(id)
              : m.ui_plan_clear_absent({ target: displayTitle(id) }, locale)}
          </span>
          {gate.matches && id !== target && targetItem && pivot(id, targetItem.kind === 'orb')}
        </>
      )
    }
    const req = gate.requirement
    if (req.kind === 'event') {
      return (
        <div className="flex w-full items-center justify-between gap-2">
          <span>
            {m.ui_plan_event_need(
              { event: coreValue(lang, 'event.' + req.key + '.label', req.key) },
              locale,
            )}
          </span>
          <button
            type="button"
            className="shrink-0 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-900 hover:bg-sky-200"
            onClick={() => onTabChange('progress')}
          >
            {m.ui_companion_tab_progress({}, locale)} →
          </button>
        </div>
      )
    }
    const count = 'minimum' in req ? req.minimum : req.exact
    const held = countOrbs(progress)
    const suggestion =
      count <= held
        ? undefined
        : plannerTargets
            .filter(
              (item) =>
                item.kind === 'orb' &&
                item.id !== target &&
                item.flag !== undefined &&
                !progress.includes(plannerClearKey(item.flag)),
            )
            .find(feasibleOrb)
    return (
      <>
        <span>
          {('minimum' in req ? m.ui_plan_orbs_min : m.ui_plan_orbs_exact)({ count, held }, locale)}
        </span>
        {suggestion && pivot(suggestion.id, true)}
      </>
    )
  }

  const decisions =
    activePlan?.choices.filter(
      (step) => step.kind === 'critical' || step.traps.length > 0 || step.unresolvedAlternatives,
    ) ?? []

  const tick = (id: string) => (showReplay ? 'replay:' : '') + target + ':' + id
  function renderChecklist() {
    const groups = new Map<string, Plan['choices']>()
    for (const step of decisions) {
      const section = pathPlanner.sectionOf(step.menu) ?? ''
      const key = (step.date ?? '') + '|' + section
      const groupSteps = groups.get(key) ?? []
      groupSteps.push(step)
      groups.set(key, groupSteps)
    }
    return [...groups].map(([key, steps]) => {
      const [date, section] = key.split('|')
      const title = chapterTitle(section)
      return (
        <section className="min-w-0" key={key}>
          <h3 className="mb-1.5 border-b border-[var(--border-soft)] pb-1 text-xs font-semibold text-muted-foreground">
            {date && displayTitle(date) !== title ? title + ' · ' + displayTitle(date) : title}
          </h3>
          <ul className="divide-y divide-border">
            {steps.map((step) => (
              <li
                className="flex min-w-0 items-start gap-2 py-2"
                key={step.choice}
                data-plan-step={step.kind}
              >
                <input
                  type="checkbox"
                  aria-label={m.ui_plan_complete({}, locale) + ' ' + displayTitle(step.menu)}
                  checked={checked.includes(tick(step.choice))}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--accent-sky)]"
                  onChange={(event) =>
                    setChecked(
                      event.target.checked
                        ? [...checked, tick(step.choice)]
                        : checked.filter((id) => id !== tick(step.choice)),
                    )
                  }
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="m-0 text-xs font-medium text-muted-foreground">
                    {displayTitle(step.menu)}
                  </p>
                  <div className="flex items-baseline gap-1.5">
                    <strong
                      className={cn(
                        'shrink-0 rounded px-1.5 py-px text-[11px] font-semibold',
                        step.kind === 'critical'
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-sky-50 text-sky-800',
                      )}
                    >
                      {(step.kind === 'critical' ? m.ui_plan_critical : m.ui_plan_recommended)(
                        {},
                        locale,
                      )}
                    </strong>
                    {jump(step.choice)}
                  </div>
                  {step.traps.length > 0 && (
                    <div className="flex items-baseline gap-1.5 text-xs">
                      <strong className="shrink-0 rounded bg-rose-50 px-1.5 py-px text-[11px] font-semibold text-rose-800">
                        ✕ {m.ui_plan_trap({}, locale)}
                      </strong>
                      <ul className="min-w-0 space-y-0.5 [&_a]:text-rose-900 [&_a]:decoration-rose-200">
                        {step.traps.map((id) => (
                          <li key={id}>{jump(id)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )
    })
  }

  const achieved =
    Boolean(chosen) &&
    (activePlan?.status === 'collected' || (chosen ? isTargetCompleted(chosen) : false))
  const effectiveAchieved = achieved && !showReplay
  const ready = activePlan?.status === 'reachable'
  const conditional = activePlan?.status === 'conditional'
  const StatusIcon = effectiveAchieved
    ? CheckCircle2
    : ready || conditional
      ? ListChecks
      : LockKeyhole
  const count = decisions.length
  const statusText = effectiveAchieved
    ? m.ui_plan_collected({}, locale)
    : conditional
      ? count === 0
        ? m.ui_plan_conditional_none({}, locale)
        : m.ui_plan_conditional({ count }, locale)
      : !ready
        ? activePlan?.status === 'unavailable'
          ? m.ui_plan_restart({}, locale)
          : m.ui_plan_blocked({}, locale)
        : count === 0
          ? m.ui_plan_none({}, locale)
          : m.ui_plan_ready({ count }, locale)

  const persistent = activePlan?.missing.filter((g) => g.kind !== 'history') ?? []
  const questions = persistent.length
    ? []
    : (activePlan?.missing.filter((g) => g.kind === 'history') ?? [])
  const notes = activePlan?.conditions.filter((check) => !check.modeled) ?? []
  const canContinue = focus !== history.start && sameEra(focus, target)
  const answers = (['current', 'school'] as const).flatMap((scope) =>
    Object.entries(history[scope] ?? {}).map(([key, answer]) => ({ scope, key, answer })),
  )
  const targetMeta = chosen ? getEndingMeta(chosen.id, lang) : undefined
  const targetSpoilerMasked = chosen
    ? isSpoilerMaskedTitle(chosen.id, shieldFor(chosen.id), revealedSpoilers)
    : false
  const targetNoteMasked = Boolean(
    chosen && targetMeta?.spoilerNote && shieldFor(chosen.id) && !revealedSpoilers.has(chosen.id),
  )

  const isAfterTarget = chosen ? pathPlanner.sectionOf(chosen.id) === 'after-story' : false
  const startLabel = history.start
    ? displayTitle(history.start)
    : isAfterTarget
      ? m.ui_companion_start_after({}, locale)
      : m.ui_companion_start_school({}, locale)

  const detailsClass = 'group rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] p-3'

  const categoryTitles: Record<TargetGroup, string> = {
    ending: m.ui_companion_endings_tab_count({ count: endingTargets.length }, locale),
    orb: m.ui_companion_orbs_tab_count({ count: orbTargets.length }, locale),
    event: m.ui_companion_events_tab_count({ count: eventTargets.length }, locale),
  }

  const [showSources, setShowSources] = useState(false)
  const maskedOrbs = orbTargets.some(item =>
    isSpoilerMaskedTitle(item.id, shieldFor(item.id), revealedSpoilers),
  )
  const orbLabel = (id: string) =>
    showSources && isSpoilerMaskedTitle(id, shieldFor(id), revealedSpoilers) ? rawText(id) : sourceLabel(id)

  return (
    <ProgressPanel
      lang={lang}
      tab={tab}
      onTabChange={(next) => {
        if (next !== 'progress') setShowSources(false)
        onTabChange(next)
      }}
      target={chosen?.id}
      planStatus={activePlan?.status}
      progress={progress}
      visitedCount={index ? countVisits(progress, index) : visitedCount}
      orbCount={orbCount}
      onOrbCountChange={onOrbCountChange}
      marks={marks}
      onToggle={onToggle}
      onResetProgress={onResetProgress}
      saveBusy={saveBusy}
      saveError={saveError}
      saveReport={saveReport}
      onImportSave={onImportSave}
      slotJump={slotEntry && (
        <button
          type="button"
          className={linkClass}
          onClick={() =>
            onJumpStep(pathPlanner.sectionOf(slotEntry.id), slotEntry.id)
          }
        >
          {m.ui_save_jump(
            { day: chapterTitle(pathPlanner.sectionOf(slotEntry.id)) },
            locale,
          )}{' '}
          →
        </button>
      )}
      onNext={() => {
        onHistory({})
        choose('')
        setCategoryTab('ending')
        onTabChange('plan')
      }}
      orbControls={
        <>
          {orbCount !== derivedCount && (
            <button
              type="button"
              className={cn(linkClass, 'mt-1 text-xs')}
              onClick={() => onOrbCountChange(derivedCount)}
            >
              {m.ui_plan_sync_orbs({ count: derivedCount }, locale)}
            </button>
          )}
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              data-plan-clear={32}
              checked={progress.includes(plannerClearKey(32))}
              onChange={() => onToggle(plannerClearKey(32))}
            />
            {m.ui_plan_spent({}, locale)}
          </label>
          {index && (
            <details className={cn(detailsClass, 'mt-2.5')} open={false}>
              <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-[var(--ink-primary)]">
                <ChevronRight
                  size={14}
                  className="shrink-0 transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
                <span>{m.ui_companion_orb_list_toggle({}, locale)}</span>
              </summary>
              {maskedOrbs && (
                <button type="button" className={cn(linkClass, 'mt-2 text-xs')}
                  aria-pressed={showSources} onClick={() => setShowSources(old => !old)}>
                  {(showSources ? m.ui_orb_hide : m.ui_orb_reveal)({}, locale)}
                </button>
              )}
              {[false, true].map((after) => {
                const sources = orbTargets.filter(
                  (item) => (pathPlanner.sectionOf(item.id) === 'after-story') === after,
                )
                return (
                  <div key={String(after)} className="mt-3 text-xs">
                    <h4 className="font-semibold text-sky-900">
                      {after ? 'AFTER STORY' : m.ui_route_era_school({}, locale)} (
                      {sources.length})
                    </h4>
                    <ul className="divide-y divide-border">
                      {sources.map((item) => {
                        const key = item.flag !== undefined ? plannerClearKey(item.flag) : ''
                        const obtained = Boolean(key && progress.includes(key))
                        return (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2 py-1.5"
                          >
                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                              {key && (
                                <input
                                  type="checkbox"
                                  data-orb-source={item.flag}
                                  checked={obtained}
                                  className="size-3.5 shrink-0 accent-[var(--accent-sky)]"
                                  onChange={() => onToggle(key)}
                                />
                              )}
                              <span
                                className={cn(
                                  'min-w-0 [overflow-wrap:anywhere]',
                                  obtained && 'text-emerald-800',
                                )}
                              >
                                {orbLabel(item.id)}
                                <small className="mt-0.5 block text-[11px] text-muted-foreground">
                                  {chapterTitle(pathPlanner.sectionOf(item.id))}
                                </small>
                              </span>
                            </label>
                            {!obtained && (
                              <button
                                type="button"
                                aria-label={m.ui_companion_get_orb_aria(
                                  { target: orbLabel(item.id) },
                                  locale,
                                )}
                                className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-900 hover:bg-sky-200"
                                onClick={() => choose(item.id)}
                              >
                                {m.ui_companion_get_orb({}, locale)} →
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
            </details>
          )}
        </>
      }
      milestones={index && (
        <section className="space-y-3 border-t border-[var(--border-soft)] pt-4">
          <details className={detailsClass} open={false}>
            <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-[var(--ink-primary)]">
              <ChevronRight
                size={14}
                className="shrink-0 transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              <span>
                {m.ui_companion_school_clears_title({ count: schoolClearsCount }, locale)}
              </span>
            </summary>
            <div className="mt-2 grid gap-1 text-xs">
              {schoolOrder.map((flag) => {
                const id = plannerData.clears[flag]
                const key = plannerClearKey(flag)
                const active = progress.includes(key)
                return (
                  <label
                    key={flag}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors',
                      active
                        ? 'border-[#9ed0b3] bg-[#effaf3] text-[#1b4f34]'
                        : 'border-transparent bg-white hover:border-[var(--border-soft)]',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      data-plan-clear={flag}
                      className="size-3.5 shrink-0 accent-[var(--accent-sky)]"
                      onChange={() => onToggle(key)}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{schoolLabel(id)}</span>
                  </label>
                )
              })}
            </div>
          </details>

          <details className={detailsClass} open={false}>
            <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-[var(--ink-primary)]">
              <ChevronRight
                size={14}
                className="shrink-0 transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              <span>{m.ui_companion_after_clears_title({}, locale)}</span>
            </summary>
            <div className="mt-2 grid gap-1 text-xs">
              {AFTER_STORY_MILESTONE_FLAGS.map((flag) => {
                const id = plannerData.clears[flag]
                const key = plannerClearKey(flag)
                const active = progress.includes(key)
                return (
                  <label
                    key={flag}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors',
                      active
                        ? 'border-[#9ed0b3] bg-[#effaf3] text-[#1b4f34]'
                        : 'border-transparent bg-white hover:border-[var(--border-soft)]',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      data-plan-clear={flag}
                      className="size-3.5 shrink-0 accent-[var(--accent-sky)]"
                      onChange={() => onToggle(key)}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{displayTitle(id)}</span>
                  </label>
                )
              })}
            </div>
          </details>
        </section>
      )}
    >
      {!index ? (
        <p role={error ? 'alert' : 'status'}>
          {(error ? m.ui_load_failed : m.ui_plan_loading)({}, locale)}
        </p>
      ) : (
        <>
          {!chosen && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {targetGroups.map((key) => (
                  <Button
                    key={key}
                    variant={group === key ? 'default' : 'outline'}
                    size="sm"
                    type="button"
                    className="h-7 px-2 text-xs"
                    aria-pressed={group === key}
                    onClick={() => {
                      if (group !== key) {
                        choose('')
                        setCategoryTab(key)
                      }
                    }}
                  >
                    {categoryTitles[key]}
                  </Button>
                ))}
              </div>
              <input
                type="search"
                data-plan-target
                value={query}
                aria-label={m.ui_plan_search({}, locale)}
                placeholder={m.ui_plan_search({}, locale)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-base"
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {(['all', 'good', 'bad', 'incomplete'] as const).map(
                  (key) =>
                    (group === 'ending' || key === 'all' || key === 'incomplete') && (
                      <button
                        type="button"
                        key={key}
                        data-plan-filter={key}
                        aria-pressed={filter === key}
                        onClick={() => setFilter(key)}
                        className="rounded-full border px-2 py-1 text-xs aria-pressed:border-sky-300 aria-pressed:bg-sky-50 aria-pressed:text-sky-900"
                      >
                        {key === 'all'
                          ? m.ui_plan_all({}, locale)
                          : key === 'incomplete'
                            ? m.ui_plan_incomplete({}, locale)
                            : key === 'good'
                              ? m.ui_plan_filter_positive({}, locale)
                              : m.ui_plan_filter_bad({}, locale)}
                      </button>
                    ),
                )}
              </div>
            </div>
          )}

          {/* IDLE STATE: Smart Next Steps + Categorized Visual Target Picker */}
          {!chosen && (
            <>
              {!visibleTargets.length && (
                <p role="status">{m.ui_plan_no_results({}, locale)}</p>
              )}
              {orbCount < 13 && orbTargets.every(isTargetCompleted) && (
                <p role="status" className="rounded-lg bg-amber-50 p-2 text-amber-900">
                  {m.ui_plan_mismatch({}, locale)}
                </p>
              )}
              {smartRecommendations.mode === 'orbs' &&
                !smartRecommendations.items.length &&
                !orbTargets.every(isTargetCompleted) && (
                  <p role="status">{m.ui_plan_no_orb({}, locale)}</p>
                )}
              {!query &&
                filter === 'all' &&
                group === 'ending' &&
                smartRecommendations.items.length > 0 && (
                  <section
                    className={cn(
                      'space-y-2 rounded-xl border p-3',
                      smartRecommendations.mode === 'true'
                        ? 'border-[#e7cb85] bg-[linear-gradient(135deg,#fffcf0_0%,#fdf3d7_100%)]'
                        : 'border-[var(--accent-sky-border)]/75 bg-[#f5fafe]',
                    )}
                    data-smart-next={smartRecommendations.mode}
                  >
                    <h3 className="m-0 flex items-start gap-1.5 text-xs font-semibold text-[var(--ink-primary)] [&>svg]:mt-0.5 [&>svg]:shrink-0">
                      <Sparkles
                        size={13}
                        className={
                          smartRecommendations.mode === 'true'
                            ? 'text-[#b57312]'
                            : 'text-[var(--accent-sky)]'
                        }
                        aria-hidden="true"
                      />
                      <span>
                        {smartRecommendations.mode === 'school'
                          ? m.ui_companion_next_school(
                              { left: smartRecommendations.left },
                              locale,
                            )
                          : smartRecommendations.mode === 'orbs'
                            ? m.ui_companion_next_orbs({}, locale)
                            : smartRecommendations.mode === 'true'
                              ? m.ui_companion_next_true({}, locale)
                              : m.ui_companion_next_explore({}, locale)}
                      </span>
                    </h3>
                    <div className="grid gap-1.5">
                      {smartRecommendations.items.map((item) => {
                        const routeId =
                          manifest.routes.find((r) =>
                            sectionsByRoute.get(r.id)?.has(pathPlanner.sectionOf(item.id)),
                          )?.id ?? 'public'
                        const isTrue = smartRecommendations.mode === 'true'
                        return (
                          <button
                            key={item.id}
                            type="button"
                            data-recommend-target={item.id}
                            onClick={() => choose(item.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                              isTrue
                                ? 'border-[#dfb355] bg-white/90 font-semibold text-[#7a4b09] hover:bg-white'
                                : 'border-[var(--border-soft)] bg-white text-[var(--ink-primary)] hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]/50',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <RouteIcon routeId={routeId} size={16} className="shrink-0" />
                              <span className="min-w-0 truncate text-[0.82rem] font-medium">
                                {isTrue
                                  ? '✦ ' + m.ui_companion_go_true({}, locale)
                                  : smartRecommendations.mode === 'school'
                                    ? schoolLabel(item.id)
                                    : sourceLabel(item.id)}
                              </span>
                            </span>
                            <ArrowRight
                              size={14}
                              className="shrink-0 text-[var(--accent-sky)]"
                              aria-hidden="true"
                            />
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}

              {/* Visual route-grouped categorized Target Picker */}
              <div className="space-y-3" data-target-picker={group}>
                {manifest.routes.map((route) => {
                  const items = visibleTargets.filter((item) =>
                    sectionsByRoute.get(route.id)?.has(pathPlanner.sectionOf(item.id)),
                  )
                  if (!items.length) return null
                  return (
                    <section key={route.id} className="space-y-1">
                      <h3 className="m-0 flex items-center gap-1.5 px-1 text-[0.74rem] font-semibold text-[var(--ink-muted)]">
                        <RouteIcon routeId={route.id} size={14} className="shrink-0" />
                        <span>{routeLabel(lang, route.id)}</span>
                      </h3>
                      <div className="grid gap-1">
                        {items.map((item) => {
                          const done = isTargetCompleted(item)
                          const meta = getEndingMeta(item.id, lang)
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-label={
                                pickerLabel(item.id) +
                                (done ? ' · ' + m.ui_plan_collected({}, locale) : '')
                              }
                              data-pick-target={item.id}
                              onClick={() => choose(item.id)}
                              className="flex w-full items-start justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-left transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[#f6fafe]"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5">
                                  <TargetBadge kind={item.kind} lang={lang} />
                                  <span className="min-w-0 text-[0.82rem] font-medium text-[var(--ink-primary)] [overflow-wrap:anywhere]">
                                    {sourceLabel(item.id)}
                                  </span>
                                </span>
                                {meta?.safeTag && (
                                  <span className="mt-0.5 block text-[0.72rem] leading-snug text-[var(--ink-muted)]">
                                    {meta.safeTag}
                                  </span>
                                )}
                              </span>
                              {done && (
                                <Check
                                  size={14}
                                  strokeWidth={2.5}
                                  role="img"
                                  className="mt-0.5 shrink-0 text-[#2b7a52]"
                                  aria-label={m.ui_plan_collected({}, locale)}
                                />
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </section>
                  )
                })}
              </div>
            </>
          )}

          {/* ACTIVE TARGET: Action-Only Checklist */}
          {chosen && activePlan && (
            <>
              {/* Target summary strip */}
              <div className="rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] p-2.5 guide-mobile:py-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TargetBadge kind={chosen.kind} lang={lang} />
                      <strong className="text-[0.88rem] text-[var(--ink-primary)] [overflow-wrap:anywhere]">
                        {displayTitle(chosen.id)}
                      </strong>
                    </div>
                    {targetMeta?.safeTag && (
                      <p className="mt-1 mb-0 text-[0.74rem] text-[var(--ink-muted)]">
                        {targetMeta.safeTag}
                      </p>
                    )}
                  </div>
                  <Button
                    data-change-target
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-xs text-[var(--ink-secondary)]"
                    onClick={() => choose('')}
                  >
                    {m.ui_companion_change_target({}, locale)}
                  </Button>
                </div>
                {(targetSpoilerMasked || targetNoteMasked) && (
                  <button
                    type="button"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#c7d5e4] bg-white px-2.5 py-1 text-[0.74rem] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent-sky)] hover:text-[var(--accent-sky-deep)]"
                    onClick={() => onRevealSpoiler(chosen.id)}
                  >
                    <Shield size={12} aria-hidden="true" />
                    <span>{m.ui_spoiler_peek({}, locale)}</span>
                    <Eye size={12} aria-hidden="true" />
                  </button>
                )}
                {targetMeta?.spoilerNote && !targetNoteMasked && (
                  <p className="mt-1.5 mb-0 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-[0.76rem] leading-relaxed text-[var(--ink-secondary)]">
                    {targetMeta.spoilerNote}
                  </p>
                )}
              </div>

              {/* Status banner */}
              <div
                role="status"
                className={cn(
                  'flex items-center gap-2 rounded-xl px-3 py-2 text-[0.82rem] font-semibold guide-mobile:px-2 guide-mobile:py-1 guide-mobile:text-xs',
                  effectiveAchieved
                    ? 'bg-emerald-50 text-emerald-900'
                    : ready
                      ? 'bg-sky-50 text-sky-900'
                      : conditional
                        ? 'bg-sky-50 text-sky-900'
                        : 'bg-amber-50 text-amber-900',
                )}
              >
                <StatusIcon size={16} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{statusText}</span>
                {achieved && (
                  <button
                    type="button"
                    className="shrink-0 rounded-md border border-current/25 bg-white px-2 py-0.5 text-[0.72rem] font-medium text-inherit hover:underline"
                    onClick={() => setReplayTarget(showReplay ? '' : target)}
                  >
                    {(showReplay ? m.ui_companion_hide_replay : m.ui_companion_view_replay)(
                      {},
                      locale,
                    )}
                  </button>
                )}
              </div>

              {!effectiveAchieved &&
                (activePlan.status !== 'blocked' ||
                  canContinue ||
                  history.start ||
                  answers.length > 0) && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-xs text-[var(--ink-secondary)] guide-mobile:py-1">
                    <span className="font-medium">
                      {m.ui_companion_start_label({}, locale)}
                      {colon}
                      {startLabel}
                    </span>
                    {canContinue && (
                      <button
                        type="button"
                        data-plan-from-card
                        className={linkClass}
                        onClick={() => onHistory({ school: history.school, start: focus })}
                      >
                        {m.ui_plan_from_card({}, locale)}
                      </button>
                    )}
                    {history.start && (
                      <button
                        type="button"
                        data-plan-from-title
                        className={linkClass}
                        onClick={() => onHistory({})}
                      >
                        {(isAfterTarget ? m.ui_plan_from_after : m.ui_plan_from_title)(
                          {},
                          locale,
                        )}
                      </button>
                    )}
                    {answers.length > 0 && (
                      <button
                        type="button"
                        className={linkClass}
                        onClick={() => onHistory({ start: history.start })}
                      >
                        {m.ui_plan_history_reset({}, locale)}
                      </button>
                    )}
                  </div>
                )}

              {/* Missing prerequisites */}
              {!effectiveAchieved && persistent.length > 0 && (
                <ul
                  className="divide-y divide-amber-200/70 rounded-xl border border-[#e7cb85] bg-[#fffcf2] px-3 py-1 text-xs"
                  aria-label={m.ui_plan_blocked({}, locale)}
                >
                  {persistent.map((gate) => (
                    <li
                      className="flex items-center justify-between gap-2 py-2"
                      key={JSON.stringify(gate)}
                    >
                      {missingRequirement(gate)}
                    </li>
                  ))}
                </ul>
              )}

              {!effectiveAchieved && answers.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {answers.map(({ scope, key, answer }) => (
                    <button
                      key={scope + key}
                      type="button"
                      data-answer={key}
                      className="rounded-lg bg-sky-50 px-2 py-1 text-left text-xs text-sky-900"
                      onClick={() => {
                        const remaining = { ...history[scope] }
                        delete remaining[key]
                        onHistory({ ...history, [scope]: remaining })
                      }}
                    >
                      {chapterTitle(pathPlanner.sectionOf(key))} · {displayTitle(key)}
                      {colon}
                      {answer === null
                        ? (plannerData.questions[key]
                            ? m.ui_plan_history_skip
                            : m.ui_plan_history_no)({}, locale)
                        : answer === key
                          ? m.ui_plan_history_yes({}, locale)
                          : displayTitle(answer)}{' '}
                      ×
                    </button>
                  ))}
                </div>
              )}

              {/* Inline history questions (only when required) */}
              {!effectiveAchieved &&
                [false, true].map((school) => {
                  const missing = questions.filter((gate) => Boolean(gate.school) === school)
                  return (
                    missing.length > 0 && (
                      <section
                        className="grid gap-2 rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] p-3"
                        key={String(school)}
                      >
                        <h3 className="m-0 text-xs font-semibold text-[var(--ink-primary)]">
                          {(school ? m.ui_plan_history_school : m.ui_plan_history_run)(
                            {},
                            locale,
                          )}
                        </h3>
                        {missing.map(historyInput)}
                      </section>
                    )
                  )
                })}

              {/* Keep unresolved choices visible alongside known traps. */}
              {!effectiveAchieved && (ready || conditional) && count > 0 && (
                <section className="grid gap-2" aria-label={m.ui_plan_choices({}, locale)}>
                  {renderChecklist()}
                  {ready &&
                    activePlan.choices.every(
                      (step) => step.kind === 'free' || decisions.includes(step),
                    ) && (
                      <p className="m-0 text-xs text-muted-foreground">
                        {m.ui_plan_unlisted({}, locale)}
                      </p>
                    )}
                </section>
              )}

              {/* Collapsible route notes for real unmodeled conditions */}
              {!effectiveAchieved && notes.length > 0 && (
                <details key={target} className={detailsClass} open={false} data-plan-notes>
                  <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-[var(--ink-primary)]">
                    <ChevronRight
                      size={14}
                      className="shrink-0 transition-transform group-open:rotate-90"
                      aria-hidden="true"
                    />
                    {m.ui_plan_notes({ count: notes.length }, locale)}
                  </summary>
                  <ul className="mt-2 grid gap-1.5 text-xs">
                    {notes.map(({ node, branch }) => (
                      <li key={node}>
                        {jump(node)}
                        {branch !== node && <> → {jump(branch)}</>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {/* Overlay toggle */}
              {!effectiveAchieved && activePlan.overlay && (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-2 text-xs font-medium text-[var(--ink-primary)]">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent-sky)]"
                    checked={overlay}
                    onChange={(event) => onOverlay(event.target.checked)}
                  />
                  <span>{m.ui_plan_overlay({}, locale)}</span>
                </label>
              )}
            </>
          )}
        </>
      )}
    </ProgressPanel>
  )
}
