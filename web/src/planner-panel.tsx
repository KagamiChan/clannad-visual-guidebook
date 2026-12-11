import { useEffect, useId, useState } from 'react'
import { useAtom } from 'jotai'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { loadNodeIndex } from './data'
import { coreValue, m, routeLabel, type Lang } from './i18n'
import { manifest, sectionLink } from './manifest'
import { createPathPlanner, type Plan, type RunHistory } from './path-planner'
import type { Gate, PlannerTarget } from './planner-types'
import { plannerChecklistAtom } from './state'
import { countOrbs, plannerClearKey } from './save'
import plannerData from 'virtual:guide-planner-data.js'

export const pathPlanner = createPathPlanner(plannerData)
export const plannerTargets = plannerData.targets

const selectClass = 'w-full min-w-0'
const linkClass = 'rounded text-left font-medium text-[var(--accent-sky-deep)] underline decoration-[var(--accent-sky-border)] underline-offset-2 [overflow-wrap:anywhere] hover:decoration-current'
const targetGroups = (['ending', 'orb', 'event'] as const)
const sectionsByRoute = new Map(manifest.routes.map(route => [route.id, new Set(route.sections.map(s => s.sectionId))]))

function groupOf(target: PlannerTarget) {
  return target.kind === 'orb' || target.kind === 'event' ? target.kind : 'ending'
}

export function PlannerPanel({
  lang, focus, target, onTarget, plan, progress, onToggle, history, onHistory,
  onJump, onProgress, overlay, onOverlay,
}: {
  lang: Lang
  focus: string
  target: string
  onTarget: (id: string) => void
  plan?: Plan
  progress: string[]
  onToggle: (key: string) => void
  history: RunHistory
  onHistory: (next: RunHistory) => void
  onJump: (section: string, id: string) => void
  onProgress: () => void
  overlay: boolean
  onOverlay: (show: boolean) => void
}) {
  const locale = { locale: lang }
  const selectId = useId()
  const [labels, setLabels] = useState<{ lang: Lang; index: Awaited<ReturnType<typeof loadNodeIndex>> }>()
  const [error, setError] = useState(false)
  const [tab, setTab] = useState<(typeof targetGroups)[number]>('ending')
  const [checked, setChecked] = useAtom(plannerChecklistAtom)
  const index = labels?.lang === lang && labels.index
  useEffect(() => {
    let current = true
    setError(false)
    loadNodeIndex(lang).then(
      next => { if (current) setLabels({ lang, index: next }) },
      () => { if (current) setError(true) },
    )
    return () => { current = false }
  }, [lang])

  const text = (id: string) => (index && index.get(id)?.text) || id
  const chapter = (section: string) => coreValue(lang, 'section.' + section + '.title', section)
  const chosen = plannerTargets.find(item => item.id === target)
  const group = chosen ? groupOf(chosen) : tab
  const choose = (id: string) => {
    const item = plannerTargets.find(entry => entry.id === id)
    if (item) setTab(groupOf(item))
    setChecked([])
    onTarget(id)
  }
  const jump = (id: string, label?: string) => {
    const section = pathPlanner.sectionOf(id)
    if (!section) return null
    const url = sectionLink(section, lang)
    // Use the same section/navigation API as other guide links.
    const href = '/' + url.params.lang + '/guide/' + section + '?node=' + encodeURIComponent(id)
    return (
      <a href={href} className={linkClass} data-plan-node={id} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        event.preventDefault()
        onJump(section, id)
      }}>{label ?? text(id)} <ArrowUpRight size={12} className="inline" aria-hidden="true" /></a>
    )
  }
  const targets = plannerTargets.filter(item => groupOf(item) === group)
  function optionLabel(id: string) {
    const duplicates = targets.filter(item => text(item.id) === text(id))
    if (duplicates.length < 2) return text(id)
    const section = pathPlanner.sectionOf(id)
    const local = duplicates.filter(item => pathPlanner.sectionOf(item.id) === section)
    const suffix = local.length > 1 ? ' (' + (local.findIndex(item => item.id === id) + 1) + ')' : ''
    return text(id) + ' · ' + chapter(section) + suffix
  }
  const titles = {
    ending: m.ui_plan_ending({}, locale), orb: m.ui_plan_orb({}, locale), event: m.ui_plan_event({}, locale),
  }

  function historyInput(scope: 'current' | 'school', key: string, gate?: Extract<Gate, { kind: 'history' }>) {
    const options = plannerData.questions[key]
    const value = history[scope]?.[key]
    const recorded = value === null ? 'skip' : value ?? ''
    const consequence = gate?.accepts.map(item =>
      item === null ? (options ? m.ui_plan_history_skip({}, locale) : m.ui_plan_history_no({}, locale))
        : options ? text(item) : m.ui_plan_history_yes({}, locale)).join(' / ')
    return (
      <label className="block space-y-1" key={scope + ':' + key}>
        <span className="block font-semibold [overflow-wrap:anywhere]">{text(key)}</span>
        {consequence && <small className="block leading-snug text-muted-foreground">{consequence}</small>}
        <NativeSelect className={selectClass} wrapperClassName={selectClass} value={recorded} data-plan-history={key}
          onChange={event => {
            const current = { ...history[scope] }
            const selected = event.target.value
            if (selected) current[key] = selected === 'skip' ? null : selected
            else delete current[key]
            onHistory({ ...history, [scope]: current })
          }}
        >
          <option value="">{m.ui_plan_history_unknown({}, locale)}</option>
          {options
            ? options.map(option => <option key={option} value={option}>{text(option)}</option>)
            : <option value={key}>{m.ui_plan_history_yes({}, locale)}</option>}
          <option value="skip">{options ? m.ui_plan_history_skip({}, locale) : m.ui_plan_history_no({}, locale)}</option>
        </NativeSelect>
      </label>
    )
  }

  function missingRequirement(gate: Exclude<Gate, { kind: 'history' }>) {
    const pivot = (id: string, compact = false) => (
      <button type="button" aria-label={m.ui_plan_pivot({ target: text(id) }, locale)}
        className="max-w-full rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-900 hover:bg-sky-200" onClick={() => { onHistory({ school: history.school }); choose(id) }} data-plan-pivot={id}>
        {compact ? m.ui_plan_action({}, locale) : text(id)} →
      </button>
    )
    if (gate.kind === 'clear') {
      const id = plannerData.clears[gate.flag]
      return (
        <>
          <span className="min-w-0 [overflow-wrap:anywhere]">{gate.matches ? text(id) : m.ui_plan_clear_absent({ target: text(id) }, locale)}</span>
          {gate.matches && id !== target && plannerTargets.some(item => item.id === id) && pivot(id, true)}
        </>
      )
    }
    const req = gate.requirement
    if (req.kind === 'event') {
      return <p>{m.ui_plan_event_need({ event: coreValue(lang, 'event.' + req.key + '.label', req.key) }, locale)}</p>
    }
    const count = 'minimum' in req ? req.minimum : req.exact
    const suggestions = count <= countOrbs(progress) ? [] : plannerTargets
      .filter(item => item.kind === 'orb' && item.id !== target && item.flag !== undefined &&
        !progress.includes(plannerClearKey(item.flag)))
      .filter(item => {
        if (pathPlanner.sectionOf(item.id) !== 'after-story') return true
        const prerequisite = pathPlanner.plan(item.id, progress, { school: history.school })
        return prerequisite.status !== 'unavailable' && prerequisite.missing.every(dependency => dependency.kind === 'history')
      })
      .slice(0, 3)
    return (
      <>
        <p>{('minimum' in req ? m.ui_plan_orbs_min : m.ui_plan_orbs_exact)({ count }, locale)}</p>
        {suggestions.length > 0 && <ul className="grid gap-1">
          {suggestions.map(item => <li key={item.id}>{pivot(item.id)}</li>)}
        </ul>}
      </>
    )
  }

  function checklist() {
    const groups = new Map<string, NonNullable<Plan['choices']>>()
    for (const step of plan?.choices ?? []) {
      if (step.kind !== 'critical' && !step.traps.length) continue
      const section = pathPlanner.sectionOf(step.menu) ?? ''
      const key = (step.date ?? '') + '|' + section
      const group = groups.get(key) ?? []
      group.push(step)
      groups.set(key, group)
    }
    return [...groups].map(([key, steps]) => {
      const [date, section] = key.split('|')
      const title = chapter(section)
      return (
        <section className="min-w-0" key={key}>
          <h3 className="mb-2 border-b border-[var(--border-soft)] pb-1 text-xs font-semibold text-muted-foreground">
            {date && text(date) !== title ? title + ' · ' + text(date) : title}
          </h3>
          <ul className="grid gap-2">
            {steps.map(step => (
              <li className="min-w-0 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-2" key={step.choice} data-plan-step={step.kind === 'critical' ? 'critical' : 'avoid'}>
                <div className="flex items-start gap-2">
                  <input type="checkbox" aria-label={m.ui_plan_complete({}, locale) + ' ' + text(step.menu)}
                    checked={checked.includes(step.choice)} className="mt-1.5 shrink-0 accent-[var(--accent-sky)]"
                    onChange={event => setChecked(event.target.checked ? [...checked, step.choice] : checked.filter(id => id !== step.choice))} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground">{text(step.menu)}</p>
                    {step.kind === 'critical' && <div>
                      <strong className="mr-1 text-xs text-emerald-800">{m.ui_plan_critical({}, locale)}</strong>
                      {jump(step.choice)}
                    </div>}
                  </div>
                </div>
                {step.traps.length > 0 && (
                  <div className="mt-1 rounded bg-[#fff1f0] px-2 py-1 text-xs text-[#88394c]" title={m.ui_plan_why_trap({}, locale)}>
                    <strong>{m.ui_plan_trap({}, locale)}</strong>
                    <ul>{step.traps.map(id => <li key={id}>{jump(id)}</li>)}</ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )
    })
  }

  const basisMessages = {
    counter: m.ui_plan_counter, aggregate: m.ui_plan_aggregate, routeState: m.ui_plan_route_state,
    sourceGuard: m.ui_plan_source_guard, retired: m.ui_plan_retired, eventOutcome: m.ui_plan_event_outcome,
  }
  const historyGates = plan?.missing.filter(g => g.kind === 'history') ?? []
  const persistent = plan?.missing.filter(g => g.kind !== 'history') ?? []
  const detailsClass = 'group rounded-lg border border-[var(--border-soft)] bg-[#f8fbfe] p-2.5'
  const primary = checklist()
  return (
    <div className="planner-panel min-w-0 space-y-3 text-[0.84rem]" data-plan-status={plan?.status ?? 'idle'}>
      {!index ? <p role={error ? 'alert' : 'status'}>{(error ? m.ui_load_failed : m.ui_plan_loading)({}, locale)}</p> : <>
        <div className="flex flex-wrap gap-1">
          {targetGroups.map(key => <Button key={key} variant={group === key ? 'default' : 'outline'} size="sm" type="button"
            aria-pressed={group === key} onClick={() => { if (group !== key) { choose(''); setTab(key) } }}>
            {titles[key]}
          </Button>)}
        </div>
        <div className="grid gap-1">
          <label htmlFor={selectId} className="text-xs font-semibold text-muted-foreground">{m.ui_plan_pick({}, locale)}</label>
          <NativeSelect id={selectId} className={selectClass} wrapperClassName={selectClass} value={target}
            data-plan-target onChange={event => choose(event.target.value)}>
            <option value="">{m.ui_plan_pick({}, locale)}</option>
            {manifest.routes.map(route => {
              const items = targets.filter(item =>
                sectionsByRoute.get(route.id)?.has(pathPlanner.sectionOf(item.id)))
              return items.length > 0 && <optgroup key={route.id} label={routeLabel(lang, route.id)}>
                {items.map(item => <option key={item.id} value={item.id}>{optionLabel(item.id)}</option>)}
              </optgroup>
            })}
          </NativeSelect>
        </div>
        {!chosen && <p className="text-xs leading-relaxed text-muted-foreground">{m.ui_plan_intro({}, locale)}</p>}
        {plan && (
          <div className="rounded-xl border border-[#e5d298] bg-[#fffbef] px-3 py-2 leading-relaxed" role="status">
            {({
              reachable: m.ui_plan_reachable, conditional: m.ui_plan_conditional, blocked: m.ui_plan_blocked,
              unavailable: m.ui_plan_unavailable, collected: m.ui_plan_collected,
            })[plan.status]({}, locale)}
          </div>
        )}
        {plan?.overlay && <section className="grid gap-2">
          <h3 className="font-semibold text-[var(--accent-sky-deep)]">{m.ui_plan_choices({}, locale)}</h3>
          <p className="text-xs text-muted-foreground">{m.ui_plan_unlisted({}, locale)}</p>
          {primary}
        </section>}
        {persistent.length > 0 && <ul className="divide-y divide-border text-xs" aria-label={m.ui_plan_blocked({}, locale)}>
          {persistent.map(gate => <li className="flex items-center justify-between gap-1 py-1.5" key={JSON.stringify(gate)}>{missingRequirement(gate)}</li>)}
        </ul>}
        <Button type="button" variant="outline" size="sm" onClick={onProgress}>{m.ui_plan_progress({}, locale)}</Button>
        {plan?.overlay && <label className="flex items-center gap-2">
          <input type="checkbox" className="accent-[var(--accent-sky)]" checked={overlay} onChange={event => onOverlay(event.target.checked)} />
          {m.ui_plan_overlay({}, locale)}
        </label>}
        <details className={detailsClass}>
          <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold">
            <ChevronRight size={15} className="shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
            {m.ui_plan_clears({}, locale)}
          </summary>
          <p className="my-1 text-xs leading-relaxed text-muted-foreground">{m.ui_plan_clears_hint({}, locale)}</p>
          {Object.entries(plannerData.clears).map(([flag, id]) => {
            const key = plannerClearKey(Number(flag))
            return <label className="flex gap-2 py-1" key={flag}>
              <input type="checkbox" checked={progress.includes(key)} data-plan-clear={flag}
                className="shrink-0 accent-[var(--accent-sky)]" onChange={() => onToggle(key)} />
              <span className="[overflow-wrap:anywhere]">{text(id)}</span>
            </label>
          })}
        </details>
        <details className={detailsClass} open={historyGates.length ? true : undefined}>
          <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold">
            <ChevronRight size={15} className="shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
            {m.ui_plan_history({}, locale)}
          </summary>
          <p className="my-1 text-xs leading-relaxed text-muted-foreground">{m.ui_plan_history_empty({}, locale)}</p>
          {focus && pathPlanner.sectionOf(focus) && focus !== history.start && <button type="button" className={linkClass}
            onClick={() => onHistory({ school: history.school, start: focus })}>{m.ui_plan_from_card({ card: text(focus) }, locale)}</button>}
          {history.start && <div className="my-1">
            <p>{m.ui_plan_from_card({ card: text(history.start) }, locale)}</p>
            <button type="button" className={linkClass} onClick={() => onHistory({ school: history.school })}>
              {m.ui_plan_from_title({}, locale)}
            </button>
          </div>}
          {(['current', 'school'] as const).map(scope => {
            const entries = new Map<string, Extract<Gate, { kind: 'history' }> | undefined>(
              Object.keys(history[scope] ?? {}).map(key => [key, undefined]),
            )
            for (const gate of historyGates) if (!!gate.school === (scope === 'school')) entries.set(gate.key, gate)
            return entries.size > 0 && <div className="mt-2 grid gap-2" key={scope}>
              <h3 className="font-semibold">{(scope === 'school' ? m.ui_plan_history_school : m.ui_plan_history_run)({}, locale)}</h3>
              {[...entries].map(([key, gate]) => historyInput(scope, key, gate))}
            </div>
          })}
        </details>
        {plan && plan.conditions.length > 0 && <details className="group rounded-lg border border-[#e5d298] bg-[#fffbef] p-2.5" open={false}>
          <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold">
            <ChevronRight size={15} className="shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
            {m.ui_plan_conditions({}, locale)}
          </summary>
          <ul className="mt-2 grid gap-2">
            {plan.conditions.map(({ node, branch, basis, modeled }) => <li key={node}>
              {jump(node)}{branch !== node && <> → {jump(branch)}</>}
              <div className="text-xs leading-snug text-muted-foreground">{(modeled ? m.ui_plan_modeled : basisMessages[basis])({}, locale)}</div>
            </li>)}
          </ul>
        </details>}
      </>}
    </div>
  )
}
