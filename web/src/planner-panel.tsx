import { useEffect, useId, useState } from 'react'
import { useAtom } from 'jotai'
import { ArrowUpRight, Route } from 'lucide-react'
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
    const pivot = (id: string) => (
      <button type="button" className={linkClass} onClick={() => { onHistory({ school: history.school }); choose(id) }} data-plan-pivot={id}>
        {m.ui_plan_pivot({ target: text(id) }, locale)} <ArrowUpRight size={12} className="inline" aria-hidden="true" />
      </button>
    )
    if (gate.kind === 'clear') {
      const id = plannerData.clears[gate.flag]
      return (
        <>
          <p>{(gate.matches ? m.ui_plan_clear_need : m.ui_plan_clear_absent)({ target: text(id) }, locale)}</p>
          {gate.matches && id !== target && plannerTargets.some(item => item.id === id) && pivot(id)}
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

  function checklist(free: boolean) {
    const groups = new Map<string, NonNullable<Plan['choices']>>()
    for (const step of plan?.choices ?? []) {
      if ((step.kind === 'free') !== free) continue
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
              <li className="min-w-0 rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-2" key={step.choice} data-plan-step={step.kind}>
                <div className="flex items-start gap-2">
                  {!free && <input type="checkbox" aria-label={m.ui_plan_complete({}, locale) + ' ' + text(step.choice)}
                    checked={checked.includes(step.choice)} className="mt-1.5 shrink-0 accent-[#31745b]"
                    onChange={event => setChecked(event.target.checked ? [...checked, step.choice] : checked.filter(id => id !== step.choice))} />}
                  <div className="min-w-0 flex-1">
                    <div>{jump(step.choice)}</div>
                    {step.free.length > 0 && <div>{step.free.map(id => <div key={id}>{jump(id)}</div>)}</div>}
                    {!free && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                      <strong>{(step.kind === 'critical' ? m.ui_plan_critical : m.ui_plan_recommended)({}, locale)}</strong>
                      {' · '}{step.why ? m.ui_plan_why({ test: text(step.why) }, locale) : m.ui_plan_why_route({}, locale)}
                    </p>}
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
  const detailsClass = 'rounded-lg border border-[var(--border-soft)] bg-[#f8fbfe] p-2.5'
  const primary = checklist(false)
  const free = checklist(true)
  return (
    <div className="planner-panel min-w-0 space-y-3 text-[0.84rem]" data-plan-status={plan?.status ?? 'idle'}>
      <h2 className="flex items-center gap-2 pr-8 text-lg font-semibold text-[var(--ink-primary)]">
        <Route size={18} aria-hidden="true" className="shrink-0 text-[var(--accent-sky-deep)]" />
        {m.ui_plan_title({}, locale)}
      </h2>
      {!index ? <p role={error ? 'alert' : 'status'}>{(error ? m.ui_load_failed : m.ui_plan_loading)({}, locale)}</p> : <>
        <div className="flex flex-wrap gap-1">
          {targetGroups.map(key => <Button key={key} variant={group === key ? 'default' : 'outline'} size="sm" type="button"
            aria-pressed={group === key} onClick={() => { choose(''); setTab(key) }}>
            {titles[key]}
          </Button>)}
        </div>
        <div className="grid gap-1">
          <label htmlFor={selectId} className="text-xs font-semibold text-muted-foreground">{m.ui_plan_pick({}, locale)}</label>
          <NativeSelect id={selectId} className={selectClass} wrapperClassName={selectClass} value={target}
            data-plan-target onChange={event => choose(event.target.value)}>
            <option value="">{m.ui_plan_pick({}, locale)}</option>
            {manifest.routes.map(route => {
              const items = plannerTargets.filter(item =>
                groupOf(item) === group && sectionsByRoute.get(route.id)?.has(pathPlanner.sectionOf(item.id)))
              return items.length > 0 && <optgroup key={route.id} label={routeLabel(lang, route.id)}>
                {items.map(item => <option key={item.id} value={item.id}>{text(item.id)}</option>)}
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
        {persistent.length > 0 && <ul className="grid gap-2" aria-label={m.ui_plan_blocked({}, locale)}>
          {persistent.map(gate => <li className={detailsClass} key={JSON.stringify(gate)}>{missingRequirement(gate)}</li>)}
        </ul>}
        <button type="button" onClick={onProgress} className={linkClass}>{m.ui_plan_progress({}, locale)}</button>
        {plan?.overlay && <label className="flex items-center gap-2">
          <input type="checkbox" className="accent-[#31745b]" checked={overlay} onChange={event => onOverlay(event.target.checked)} />
          {m.ui_plan_overlay({}, locale)}
        </label>}
        <details className={detailsClass}>
          <summary className="cursor-pointer font-semibold">{m.ui_plan_clears({}, locale)}</summary>
          <p className="my-1 text-xs leading-relaxed text-muted-foreground">{m.ui_plan_clears_hint({}, locale)}</p>
          {Object.entries(plannerData.clears).map(([flag, id]) => {
            const key = plannerClearKey(Number(flag))
            return <label className="flex gap-2 py-1" key={flag}>
              <input type="checkbox" checked={progress.includes(key)} data-plan-clear={flag}
                className="shrink-0 accent-[#31745b]" onChange={() => onToggle(key)} />
              <span className="[overflow-wrap:anywhere]">{text(id)}</span>
            </label>
          })}
        </details>
        <details className={detailsClass} open={historyGates.length ? true : undefined}>
          <summary className="cursor-pointer font-semibold">{m.ui_plan_history({}, locale)}</summary>
          <p className="my-1 text-xs leading-relaxed text-muted-foreground">{m.ui_plan_history_empty({}, locale)}</p>
          {focus && focus !== history.start && <button type="button" className={linkClass}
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
        {plan && plan.conditions.length > 0 && <details className="rounded-lg border border-[#e5d298] bg-[#fffbef] p-2.5" open>
          <summary className="cursor-pointer font-semibold">{m.ui_plan_conditions({}, locale)}</summary>
          <ul className="mt-2 grid gap-2">
            {plan.conditions.map(({ node, branch, basis, modeled }) => <li key={node}>
              {jump(node)}{branch !== node && <> → {jump(branch)}</>}
              <div className="text-xs leading-snug text-muted-foreground">{(modeled ? m.ui_plan_modeled : basisMessages[basis])({}, locale)}</div>
            </li>)}
          </ul>
        </details>}
        {primary.length > 0 && <div className="grid gap-3">{primary}</div>}
        {free.length > 0 && <details className={detailsClass}>
          <summary className="cursor-pointer font-semibold">{m.ui_plan_free({}, locale)}</summary>
          <div className="mt-2 grid gap-3">{free}</div>
        </details>}
      </>}
    </div>
  )
}
