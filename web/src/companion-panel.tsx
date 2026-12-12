import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue } from 'jotai'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Eye,
  FileUp,
  ListChecks,
  LockKeyhole,
  Minus,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { loadNodeIndex } from './data'
import { getEndingMeta, isSpoilerMaskedTitle, maskNodeTitle } from './ending-meta'
import { coreValue, m, routeLabel, type Lang } from './i18n'
import { EventIcon, RouteIcon } from './icons'
import { manifest, sectionLink } from './manifest'
import { visitedCount as countVisits } from './progress'
import { OfflineGuide } from './offline-guide'
import { createPathPlanner, type Plan, type RunHistory } from './path-planner'
import type { Gate, HistoryGate, PlannerTarget, TargetKind } from './planner-types'
import {
  AFTER_STORY_CLEAR_FLAGS,
  PLANNER_CLEAR_FLAGS,
  countOrbs,
  isFreshSave,
  derivedOrbCount,
  toggleProgressMark,
  plannerClearKey,
  type SaveFactKey,
  type SaveReport,
  type SaveSyncSummary,
} from './save'
import {
  lastSaveSyncAtom,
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
const SAVE_SYNCED_EVENTS = new Set(['Master', '64HIT'])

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

function saveFactLabel(lang: Lang, key: SaveFactKey): string {
  if (key === 'orbs') return m.ui_save_fact_orbs({}, { locale: lang })
  if (key === 'master') return m.ui_save_fact_master({}, { locale: lang })
  if (key === 'hit64') return m.ui_save_fact_hit64({}, { locale: lang })
  if (key === 'savedAt') return m.ui_save_fact_saved_at({}, { locale: lang })
  if (key === 'title') return m.ui_save_fact_title({}, { locale: lang })
  return m.ui_save_fact_scene({}, { locale: lang })
}

function saveFactValue(lang: Lang, key: SaveFactKey, value: string): string {
  if ((key === 'master' || key === 'hit64') && (value === 'true' || value === 'false')) {
    return value === 'true'
      ? m.ui_save_yes({}, { locale: lang })
      : m.ui_save_no({}, { locale: lang })
  }
  return value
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
        ★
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
  const lastSync = useAtomValue(lastSaveSyncAtom)
  const [draft, setDraft] = useState<string>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'good' | 'bad' | 'incomplete'>('all')
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0)
  }, [target, tab])
  const orbInputId = useId()
  const tabListId = useId()
  const planTabRef = useRef<HTMLButtonElement>(null)
  const progressTabRef = useRef<HTMLButtonElement>(null)
  const [labels, setLabels] = useState<
    { lang: Lang; index: Awaited<ReturnType<typeof loadNodeIndex>> } | undefined
  >(() => (initialNodeIndex ? { lang, index: initialNodeIndex } : undefined))
  const [error, setError] = useState(false)
  const [categoryTab, setCategoryTab] = useState<TargetGroup>('ending')
  const [checked, setChecked] = useAtom(plannerChecklistAtom)
  const [dragging, setDragging] = useState(false)
  const [replayTarget, setReplayTarget] = useAtom(plannerReplayAtom)
  const showReplay = replayTarget === target && !!target
  const [confirmReset, setConfirmReset] = useState(false)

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

  const lookup = (id: string, fallback: string) => coreValue(lang, id, fallback)
  const rawText = (id: string) => (index && index.get(id)?.text) || id
  const displayTitle = (id: string) =>
    maskNodeTitle(id, rawText(id), lang, spoilerShield, revealedSpoilers)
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
  const afterStoryUnlocked = schoolClearsCount >= AFTER_STORY_CLEAR_FLAGS.length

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

  const handleSaveFile = (file: File | undefined) => {
    if (!file) return
    onTabChange('progress')
    void onImportSave(file)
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
    ? isSpoilerMaskedTitle(chosen.id, spoilerShield, revealedSpoilers)
    : false
  const targetNoteMasked = Boolean(
    chosen && targetMeta?.spoilerNote && spoilerShield && !revealedSpoilers.has(chosen.id),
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

  return (
    <div
      ref={panel}
      className={cn(
        'companion-panel flex min-h-full min-w-0 flex-col gap-2 pt-2 text-[0.84rem] guide-mobile:gap-1 guide-mobile:pt-0 transition-colors',
        dragging && 'rounded-xl ring-2 ring-[var(--accent-gold)] ring-offset-2',
      )}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        handleSaveFile(event.dataTransfer.files?.[0])
      }}
    >
      {dragging && tab === 'plan' && (
        <p className="sticky top-0 z-10 bg-amber-50 p-2 text-xs text-amber-950">
          {m.ui_save_import_hint({}, locale)} {m.ui_save_import_merge_note({}, locale)}
        </p>
      )}
      {!(chosen && tab === 'plan') && (
        <div className="companion-summary flex min-h-10 items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[linear-gradient(135deg,#fffef9_0%,#f4f9fe_100%)] px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className="inline-flex items-center gap-1 text-[0.8rem] font-semibold tabular-nums text-[#9c6510]"
              data-summary-orbs={orbCount}
            >
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>{orbCount}/13</span>
            </span>
            <span className="text-[var(--border-strong)]" aria-hidden="true">
              ·
            </span>
            {afterStoryUnlocked ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#e7cb85] bg-[#fdf3d7] px-2 py-0.5 text-[0.72rem] font-semibold text-[#8a580e]">
                <Check size={11} strokeWidth={2.6} aria-hidden="true" />
                <span>{m.ui_companion_after_unlocked({}, locale)}</span>
              </span>
            ) : (
              <span className="text-[0.78rem] font-medium tabular-nums text-[var(--ink-secondary)]">
                {m.ui_companion_school_progress({ count: schoolClearsCount }, locale)}
              </span>
            )}
          </div>
          {tab === 'plan' && (
            <Button size="sm" variant="outline" onClick={() => onTabChange('progress')}>
              <FileUp size={13} aria-hidden="true" />
              {m.ui_companion_import_save({}, locale)}
            </Button>
          )}
        </div>
      )}

      {/* Two primary tabs */}
      <div className="sticky top-0 z-[2] -mx-1 bg-white px-1 py-1">
        <div
          role="tablist"
          aria-label={m.ui_companion_title({}, locale)}
          className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-soft)] bg-[#f1f6fb] p-1"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const next: CompanionTab =
              event.key === 'Home'
                ? 'plan'
                : event.key === 'End'
                  ? 'progress'
                  : tab === 'plan'
                    ? 'progress'
                    : 'plan'
            onTabChange(next)
            ;(next === 'plan' ? planTabRef : progressTabRef).current?.focus()
          }}
        >
          <button
            ref={planTabRef}
            id={`${tabListId}-tab-plan`}
            type="button"
            role="tab"
            aria-selected={tab === 'plan'}
            aria-controls={`${tabListId}-panel-plan`}
            tabIndex={tab === 'plan' ? 0 : -1}
            data-companion-tab="plan"
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition-colors duration-100 motion-reduce:transition-none',
              tab === 'plan'
                ? 'bg-white text-[var(--accent-sky-deep)] shadow-xs'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
            )}
            onClick={() => onTabChange('plan')}
          >
            <Compass size={14} strokeWidth={2} aria-hidden="true" />
            <span>{m.ui_companion_tab_plan({}, locale)}</span>
          </button>
          <button
            ref={progressTabRef}
            id={`${tabListId}-tab-progress`}
            type="button"
            role="tab"
            aria-selected={tab === 'progress'}
            aria-controls={`${tabListId}-panel-progress`}
            tabIndex={tab === 'progress' ? 0 : -1}
            data-companion-tab="progress"
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.8rem] font-semibold transition-colors duration-100 motion-reduce:transition-none',
              tab === 'progress'
                ? 'bg-white text-[var(--accent-sky-deep)] shadow-xs'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
            )}
            onClick={() => onTabChange('progress')}
          >
            <ListChecks size={14} strokeWidth={2} aria-hidden="true" />
            <span>{m.ui_companion_tab_progress({}, locale)}</span>
          </button>
        </div>
      </div>

      {tab === 'plan' ? (
        <div
          role="tabpanel"
          id={`${tabListId}-panel-plan`}
          aria-labelledby={`${tabListId}-tab-plan`}
          className="planner-panel min-w-0 space-y-2 guide-mobile:space-y-1"
          data-active-target={chosen?.id}
          data-plan-status={activePlan?.status ?? 'idle'}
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
        </div>
      ) : (
        /* TAB 2: MY PROGRESS */
        <div
          role="tabpanel"
          id={`${tabListId}-panel-progress`}
          aria-labelledby={`${tabListId}-tab-progress`}
          className="progress-panel flex min-w-0 flex-col gap-4"
        >
          {/* Save Import */}
          <section
            className={cn(
              'save-import rounded-xl border-[1.5px] border-dashed p-3.5 transition-colors',
              dragging
                ? 'border-[var(--accent-gold)] bg-[#fffbf0]'
                : 'border-[#c3d3e2] bg-[#f8fbfe]',
            )}
          >
            <h3 className="m-0 mb-1 text-[0.84rem] font-semibold text-foreground">
              {m.ui_save_import_title({}, locale)}
            </h3>
            <p className="m-0 mb-2.5 text-xs leading-relaxed text-muted-foreground">
              {m.ui_save_import_hint({}, locale)}
            </p>
            <p className="mb-2 text-xs leading-relaxed text-amber-950" data-save-warning>
              {m.ui_save_import_merge_note({}, locale)}
            </p>
            <details className="mb-2 text-xs">
              <summary className="cursor-pointer font-semibold text-sky-900">
                {m.ui_save_location({}, locale)}
              </summary>
              <code className="block py-1 [overflow-wrap:anywhere]">
                Windows · steamapps/common/CLANNAD/savedata/global.sav
              </code>
              {m.ui_save_deck({}, locale)}
            </details>
            {lastSync && !saveReport && (
              <p className="mb-2 text-xs text-emerald-900 [overflow-wrap:anywhere]" data-last-sync>
                {m.ui_save_last(
                  {
                    file: lastSync.fileName,
                    date: new Date(lastSync.syncedAt).toLocaleString(lang),
                  },
                  locale,
                )}
                <br />
                {m.ui_companion_save_summary(
                  { orbs: lastSync.orbs, school: lastSync.schoolClears },
                  locale,
                )}
              </p>
            )}
            <label
              className={cn(
                'relative inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 text-[0.84rem] font-medium text-foreground shadow-xs transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]/70 hover:text-[var(--accent-sky-deep)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
                saveBusy && 'pointer-events-none opacity-55',
              )}
            >
              <FileUp size={15} strokeWidth={2} aria-hidden="true" />
              <span>{m.ui_save_import_button({}, locale)}</span>
              <input
                type="file"
                accept=".sav"
                className="sr-only"
                aria-label={m.ui_save_import_button({}, locale)}
                disabled={saveBusy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void onImportSave(file)
                }}
              />
            </label>
            <p className="mt-1.5 mb-0 flex items-center gap-1 text-[0.72rem] text-muted-foreground">
              <LockKeyhole size={11} className="shrink-0" aria-hidden="true" />
              <span>{m.ui_companion_save_privacy({}, locale)}</span>
            </p>

            {saveBusy && (
              <p className="mt-2 mb-0 text-xs text-muted-foreground" role="status">
                {m.ui_save_import_reading({}, locale)}
              </p>
            )}
            {saveError && (
              <p
                className="save-error mt-2.5 mb-0 flex items-start gap-1.5 rounded-lg border border-[#efc4cf] bg-[#fff3f6] px-2.5 py-2 text-xs leading-snug text-[#9c2a46]"
                role="alert"
              >
                <AlertCircle
                  size={14}
                  strokeWidth={2}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{m.ui_save_import_error({}, locale)}</span>
              </p>
            )}
            {saveReport && (
              <div
                className="save-result mt-3 rounded-lg border border-[var(--border-soft)] bg-white p-3 shadow-xs"
                data-kind={saveReport.kind}
                data-file={saveReport.fileName}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="m-0 text-[0.84rem] font-semibold text-foreground">
                    {m.ui_save_import_result({}, locale)}
                  </h4>
                  <Badge variant={saveReport.kind === 'global' ? 'enter' : 'secondary'}>
                    {saveReport.kind === 'global'
                      ? m.ui_save_import_kind_global({}, locale)
                      : m.ui_save_import_kind_slot({}, locale)}
                  </Badge>
                </div>
                <p className="mt-1.5 mb-0 break-words text-xs text-muted-foreground">
                  {m.ui_save_import_file({}, locale)}
                  {colon}
                  <code className="rounded bg-muted px-1.5 py-px text-[0.74rem] text-foreground">
                    {saveReport.fileName}
                  </code>
                </p>
                <dl className="save-facts my-2.5 grid grid-cols-2 gap-x-2.5 gap-y-1.5 rounded-lg border border-[#e5edf5] bg-[#f8fbfe] px-2.5 py-2 text-xs">
                  {saveReport.facts.map((fact) => (
                    <div
                      key={fact.key}
                      data-fact={fact.key}
                      data-value={fact.value}
                      className="flex flex-col gap-0.5"
                    >
                      <dt className="text-[0.7rem] font-medium text-muted-foreground">
                        {saveFactLabel(lang, fact.key)}
                      </dt>
                      <dd className="m-0 break-words font-semibold text-foreground">
                        {saveFactValue(lang, fact.key, fact.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div>
                  <h5 className="mt-2 mb-1.5 text-xs font-semibold text-muted-foreground">
                    {m.ui_save_import_applied({}, locale)}
                  </h5>
                  {saveReport.import.inspectOnly ? (
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                      {m.ui_save_import_inspect_only({}, locale)}
                      {slotEntry && (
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
                    </p>
                  ) : (
                    (() => {
                      const sync = saveReport.sync
                      const isBlankGlobal = isFreshSave(saveReport)
                      const clearsUpdated = sync?.clearsChanged
                      return (
                        <>
                          {isBlankGlobal ? (
                            <p
                              className="m-0 rounded-lg border border-[var(--border-soft)] bg-[#f8fbfe] px-2.5 py-2 text-xs text-[var(--ink-secondary)]"
                              data-save-blank="true"
                            >
                              {m.ui_companion_save_blank({}, locale)}
                            </p>
                          ) : (
                            <>
                              {sync?.orbsAfter === undefined ||
                              sync.schoolClearsCount === undefined ||
                              sync.clearedTotal === undefined ? (
                                <p className="text-xs text-amber-900">
                                  {m.ui_save_partial({}, locale)}
                                </p>
                              ) : (
                                <p className="mt-0 mb-2 flex items-start gap-1.5 rounded-lg border border-[#b4dfc5] bg-[#effaf3] px-2.5 py-1.5 text-xs font-medium text-[#1b4f34]">
                                  <CheckCircle2
                                    size={14}
                                    className="mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {m.ui_companion_save_summary(
                                      {
                                        orbs: sync.orbsAfter,
                                        school: sync.schoolClearsCount,
                                      },
                                      locale,
                                    )}
                                  </span>
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1.5">
                                {saveReport.import.orbs !== undefined && (
                                  <Badge
                                    variant="enter"
                                    className="rounded-md py-1 text-left whitespace-normal"
                                  >
                                    <CheckCircle2 size={12} strokeWidth={2.2} aria-hidden="true" />
                                    <span>
                                      {m.ui_save_import_applied_orbs(
                                        { count: saveReport.import.orbs },
                                        locale,
                                      )}
                                    </span>
                                  </Badge>
                                )}
                                {saveReport.import.events.map((event) => (
                                  <Badge
                                    variant="enter"
                                    key={event}
                                    className="rounded-md py-1 text-left whitespace-normal"
                                  >
                                    <CheckCircle2 size={12} strokeWidth={2.2} aria-hidden="true" />
                                    <span>
                                      {m.ui_save_import_applied_event(
                                        { event: lookup('event.' + event + '.label', event) },
                                        locale,
                                      )}
                                    </span>
                                  </Badge>
                                ))}
                              </div>
                              {clearsUpdated && (
                                <p className="mt-2 mb-0 text-xs text-muted-foreground">
                                  {m.ui_plan_save_clears({}, locale)}
                                </p>
                              )}
                            </>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2.5 w-full justify-center gap-1.5 text-xs"
                            onClick={() => {
                              onHistory({})
                              choose('')
                              setCategoryTab('ending')
                              onTabChange('plan')
                            }}
                          >
                            <Target size={13} aria-hidden="true" />
                            <span>{m.ui_companion_save_cta_next({}, locale)}</span>
                            <ArrowRight size={13} aria-hidden="true" />
                          </Button>
                          <p className="mt-2 mb-0 text-[0.72rem] leading-relaxed text-muted-foreground">
                            {m.ui_save_import_merge_note({}, locale)}
                          </p>
                        </>
                      )
                    })()
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Light Orbs */}
          <section className="border-t border-[var(--border-soft)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="m-0 inline-flex items-center gap-1.5 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
                <Sparkles
                  size={14}
                  strokeWidth={2}
                  className="text-[var(--accent-gold)]"
                  aria-hidden="true"
                />
                <span>{m.ui_light_orbs({}, locale)}</span>
              </h3>
              <span
                className="text-xs font-semibold tabular-nums text-[#9c6510]"
                aria-hidden="true"
              >
                {orbCount} / 13
              </span>
            </div>
            <div className="orb-count flex items-center justify-between gap-2.5 rounded-xl border border-border bg-[#fffdf7] px-3 py-2 text-[0.82rem] text-foreground">
              <label htmlFor={orbInputId}>{m.ui_light_orbs_count_label({}, locale)}</label>
              <span className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-md p-0"
                  disabled={orbCount <= 0}
                  aria-label={m.ui_light_orbs_dec({}, locale)}
                  onClick={() => onOrbCountChange(Math.max(0, orbCount - 1))}
                >
                  <Minus size={13} strokeWidth={2.2} aria-hidden="true" />
                </Button>
                <input
                  id={orbInputId}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={13}
                  step={1}
                  value={draft ?? String(orbCount)}
                  onBlur={() => setDraft(undefined)}
                  className="h-7 w-14 rounded-md border border-border bg-white px-1.5 text-center font-semibold tabular-nums text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  aria-label={m.ui_light_orbs_count_label({}, locale)}
                  aria-describedby="orb-count-hint"
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    const next = Number(value)
                    if (value && Number.isInteger(next) && next >= 0 && next <= 13) {
                      setDraft(undefined)
                      onOrbCountChange(next)
                    } else setDraft(value)
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-md p-0"
                  disabled={orbCount >= 13}
                  aria-label={m.ui_light_orbs_inc({}, locale)}
                  onClick={() => onOrbCountChange(Math.min(13, orbCount + 1))}
                >
                  <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                </Button>
              </span>
            </div>
            <div className="my-2.5 grid grid-cols-13 gap-1" aria-hidden="true">
              {Array.from({ length: 13 }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-2 rounded-full transition-all duration-150',
                    i < orbCount
                      ? 'bg-[linear-gradient(90deg,#e09c2b,#f4ca62)] shadow-[0_0_8px_rgba(224,156,43,0.48)]'
                      : 'bg-[#e5edf5]',
                  )}
                />
              ))}
            </div>
            <p
              className="m-0 text-[0.74rem] leading-relaxed text-muted-foreground"
              id="orb-count-hint"
            >
              {m.ui_light_orbs_count_hint({}, locale)}
            </p>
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
                                  {sourceLabel(item.id)}
                                  <small className="mt-0.5 block text-[11px] text-muted-foreground">
                                    {chapterTitle(pathPlanner.sectionOf(item.id))}
                                  </small>
                                </span>
                              </label>
                              {!obtained && (
                                <button
                                  type="button"
                                  aria-label={m.ui_companion_get_orb_aria(
                                    { target: sourceLabel(item.id) },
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
          </section>

          {/* School Life unlocks and AFTER STORY milestones */}
          {index && (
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

          {/* Special Events */}
          <section className="border-t border-[var(--border-soft)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="m-0 text-[0.84rem] font-semibold text-[var(--ink-primary)]">
                {m.ui_special_events({}, locale)}
              </h3>
              <span
                className="text-xs font-semibold tabular-nums text-muted-foreground"
                aria-hidden="true"
              >
                {marks.filter((mark) => progress.includes(mark)).length} / {marks.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {marks.map((mark) => {
                const active = progress.includes(mark)
                const synced = SAVE_SYNCED_EVENTS.has(mark)
                return (
                  <label
                    key={mark}
                    className={cn(
                      'check m-0 flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[0.82rem] transition-colors',
                      active
                        ? 'border-[#9ed0b3] bg-[#effaf3] font-medium text-[#1b4f34]'
                        : 'border-[var(--border-soft)] bg-white hover:border-[var(--accent-sky-border)] hover:bg-[#f8fbfe]',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-[15px] w-[15px] shrink-0 accent-[var(--accent-sky)]"
                      checked={active}
                      onChange={() => onToggle(mark)}
                    />
                    <EventIcon mark={mark} active={active} size={19} />
                    <span className="min-w-0 flex-1">
                      {lookup('event.' + mark + '.label', mark)}
                    </span>
                    {synced && (
                      <span className="shrink-0 rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)] px-1.5 py-px text-[10px] font-medium text-[var(--accent-sky-deep)]">
                        {m.ui_companion_save_synced_badge({}, locale)}
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          </section>

          {/* Visited count & Reset with confirmation */}
          <section className="space-y-2 border-t border-[var(--border-soft)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 inline-block rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-sky-deep)]">
                {m.ui_progress_count(
                  { count: index ? countVisits(progress, index) : visitedCount },
                  locale,
                )}
              </p>
              {!confirmReset && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-[#9c2a46]"
                  onClick={() => setConfirmReset(true)}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{m.ui_companion_reset_progress({}, locale)}</span>
                </Button>
              )}
            </div>
            {confirmReset && (
              <div className="rounded-xl border border-[#efc4cf] bg-[#fff5f7] p-2.5 text-xs text-[#7c2238]">
                <p className="mt-0 mb-2 font-medium">
                  {m.ui_companion_reset_confirm_msg({}, locale)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-[#e29aad] bg-white text-xs text-[#9c2a46] hover:bg-[#ffe8ee]"
                    onClick={() => {
                      onResetProgress()
                      setConfirmReset(false)
                    }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>{m.ui_companion_reset_confirm_btn({}, locale)}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => setConfirmReset(false)}
                  >
                    {m.ui_companion_reset_cancel({}, locale)}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* Offline PWA Guide cleanly integrated at bottom of Tab 2 */}
          <OfflineGuide key={lang} lang={lang} />
        </div>
      )}
    </div>
  )
}
