import { Link } from '@tanstack/react-router'
import { useId, useState, type ReactNode } from 'react'
import { ArrowUpRight, Circle, MessageSquareText, Minus, Plus, RotateCcw } from 'lucide-react'
import { EventBadge, FlowchartNodeCard, KeyChoiceBadge, ProgressMark } from './flowchart-node-card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EventIcon } from './icons'
import { coreValue, LANG_KEY, m, type Lang } from './i18n'
import { manifest, sectionLink } from './manifest'

const preview = {
  style: { position: 'relative', width: '100%', cursor: 'default' },
  onPrimary: () => {},
} as const

function CardExample({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  return (
    <div className="grid items-center gap-6 sm:grid-cols-2 sm:gap-8">
      <div inert className="chart-canvas-bg rounded-2xl border border-[var(--border-soft)] px-3 py-7 sm:py-10">
        <div className="mx-auto max-w-[224px]">
          <FlowchartNodeCard {...preview} lang={lang} kind="selection" commentNumber="8"
            title={m.ui_anatomy_sample_branch({}, locale)} events={['Basketball']}
            badges={[{ effect: 'enter', label: m.ui_anatomy_sample_badge({}, locale) }]} />
        </div>
        <svg className="h-11 w-full" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden>
          <path d="M150 0V20 M72 40V26Q72 20 78 20H222Q228 20 228 26V40"
            fill="none" stroke="#89a0b6" strokeWidth="1.5" />
          <path d="M68 37h8l-4 7z M224 37h8l-4 7z" fill="#89a0b6" />
        </svg>
        <div className="grid grid-cols-2 gap-3">
          {[m.ui_anatomy_sample_opt1, m.ui_anatomy_sample_opt2].map(option => (
            <FlowchartNodeCard {...preview} key={option({}, locale)} lang={lang} kind="option" title={option({}, locale)} />
          ))}
        </div>
      </div>
      <ol className="grid gap-5 text-sm leading-relaxed text-[var(--ink-secondary)]">
        {[m.ui_anatomy_header, m.ui_anatomy_call_badge, m.ui_anatomy_drawer].map((line, index) => (
          <li key={index} className="flex gap-3">
            <span className="text-xl leading-6 text-sky-800">{'①②③'[index]}</span>
            {line({}, locale)}
          </li>
        ))}
      </ol>
    </div>
  )
}

function CardTypes({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const types = [
    ['date', m.ui_kinds_date, m.ui_guide_node_date],
    ['selection', m.ui_kinds_selection, m.ui_guide_node_selection],
    ['option', m.ui_kinds_option, m.ui_guide_node_option],
    ['event', m.ui_kinds_event, m.ui_guide_node_event],
    ['orb', m.ui_kinds_orb, m.ui_guide_node_orb],
    ['condition', m.ui_kinds_condition, m.ui_guide_node_condition],
    ['condition_branch', m.ui_condition_branch_of, m.ui_prior_desc],
    ['jump', m.ui_kinds_jump, m.ui_jump_desc],
    ['quit', m.ui_positive_ending, m.ui_positive_desc, true],
    ['quit', m.ui_guide_negative, m.ui_guide_node_quit, false],
  ] as const
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {types.map(([kind, name, description, positiveEnding]) => (
        <div key={name({}, locale)} className="min-w-0">
          <dt>
            <span className="sr-only">{name({}, locale)}</span>
            <div inert>
              <FlowchartNodeCard {...preview} lang={lang} kind={kind} title={name({}, locale)}
                conditionBranch={kind === 'condition_branch'} positiveEnding={positiveEnding} />
            </div>
          </dt>
          <dd className="mt-1 px-1 text-[13px] leading-5 text-muted-foreground">{description({}, locale)}</dd>
        </div>
      ))}
    </dl>
  )
}

function BadgeGroup({ title, rows }: { title: string; rows: [ReactNode, string][] }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-sky-900">{title}</h3>
      <dl className="grid grid-cols-[minmax(5.5rem,max-content)_1fr] items-center gap-x-3 gap-y-1.5 text-[13px] leading-snug">
        {rows.map(([sample, description]) => (
          <div key={description} className="contents">
            <dt className="flex min-h-6 max-w-[8rem] items-center justify-start">{sample}</dt>
            <dd className="text-[var(--ink-secondary)]">{description}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function BadgeLegend({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  return (
    <div className="grid gap-4">
      <div className="grid gap-6 sm:grid-cols-2">
        <BadgeGroup title={m.ui_guide_routes_title({}, locale)} rows={[
          [<Badge variant="enter"><Plus size={10} />{m.ui_badge_enter({}, locale)}</Badge>, m.ui_badge_enter_desc({}, locale)],
          [<Badge variant="exit"><Minus size={10} />{m.ui_badge_exit({}, locale)}</Badge>, m.ui_badge_exit_desc({}, locale)],
          [<KeyChoiceBadge lang={lang} />, m.ui_key_choice_desc({}, locale)],
          [<span className="mx-1 min-w-16 rounded-md bg-white px-2 py-0.5 text-center text-xs font-medium text-[#91394b] outline-2 outline-dashed outline-[#af5163] outline-offset-1">
            {m.ui_plan_trap({}, locale)}
          </span>, m.ui_avoid_desc({}, locale)],
          [<Badge variant="untrigger"><Circle size={8} />{m.ui_badge_untrigger({}, locale)}</Badge>, m.ui_badge_untrigger_desc({}, locale)],
          [<Badge variant="untrigger" className="whitespace-normal"><Circle size={8} />{m.ui_includes_skipped({}, locale)}</Badge>, m.ui_skipped_desc({}, locale)],
        ]} />
        <BadgeGroup title={m.ui_guide_status_title({}, locale)} rows={[
          [<Badge className="border-[#e5cd90] bg-[#fdf4db] text-[#7a5110]">{m.ui_condition_source_short({}, locale)}<ArrowUpRight size={11} /></Badge>, m.ui_source_desc({}, locale)],
          [<Badge className="border-violet-200 bg-violet-50 text-violet-900">{m.ui_kinds_jump({}, locale)}<ArrowUpRight size={11} /></Badge>, m.ui_jump_desc({}, locale)],
          [<Badge variant="note"><MessageSquareText size={11} />{m.ui_note_short({}, locale)}</Badge>, m.ui_guide_note_desc({}, locale)],
          [<EventBadge lang={lang} mark="Basketball" />, m.ui_guide_event_pill_desc({}, locale)],
          [<ProgressMark lang={lang} />, m.ui_progress_met({}, locale)],
          [<RotateCcw size={13} className="text-violet-700" />, m.ui_chapter_return({}, locale)],
        ]} />
      </div>
      <section className="border-t border-[var(--border-soft)] pt-3">
        <h3 className="mb-3 text-sm font-semibold text-sky-900">{m.ui_guide_events_title({}, locale)}</h3>
        <ul className="event-legend grid gap-2 text-[13px] leading-snug sm:grid-cols-2">
          {manifest.assets?.eventMarks?.map(mark => (
            <li key={mark} className="flex items-center gap-2.5 rounded-lg border border-[var(--border-soft)] bg-slate-50 px-3 py-1.5">
              <EventIcon mark={mark} active size={18} className="shrink-0" />
              {coreValue(lang, 'event.' + mark + '.legendLabel', mark)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export function GuideIntro({ lang, onNavigate }: { lang: Lang; onNavigate?: () => void }) {
  const locale = { locale: lang }
  return (
    <article className="guide-intro overflow-auto bg-white text-sm leading-relaxed text-[var(--ink-secondary)]">
      <header className="chapter rapeseed-banner border-b border-[var(--border-soft)] px-6 py-4">
        <h1 className="text-2xl font-semibold text-[var(--ink-primary)]">{m.ui_intro({}, locale)}</h1>
      </header>
      <div className="mx-auto grid max-w-4xl gap-7 px-5 py-7 sm:px-10 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-sky-900">
        <section>
          <h2>{m.ui_intro_flow({}, locale)}</h2>
          <p>{m.ui_intro_routes({}, locale)}</p>
          <p className="mt-2">{m.ui_intro_orbs({}, locale)}</p>
        </section>
        <section className="border-t border-[var(--border-soft)] pt-5">
          <h2>{m.ui_guide_example({}, locale)}</h2>
          <p className="mb-4">{m.ui_quick_menu({}, locale)} {m.ui_quick_shield({}, locale)}</p>
          <CardExample lang={lang} />
        </section>
        <section>
          <h2>{m.ui_guide_nodes_title({}, locale)}</h2>
          <CardTypes lang={lang} />
        </section>
        <section>
          <h2>{m.ui_guide_badges_title({}, locale)}</h2>
          <BadgeLegend lang={lang} />
        </section>
        <section className="border-t border-[var(--border-soft)] pt-5">
          <h2>{m.ui_companion_title({}, locale)}</h2>
          <p>{m.ui_quick_plan({}, locale)}</p>
          <p className="mt-2">{m.ui_quick_save({}, locale)}</p>
        </section>
        <Link onClick={onNavigate} className="w-fit rounded-lg bg-sky-800 px-4 py-2.5 font-semibold text-white no-underline hover:bg-sky-900"
          {...sectionLink('public/apr-14', lang)}>{m.ui_intro_start({}, locale)} →</Link>
      </div>
    </article>
  )
}

export function GuideDialog({ children, open, onOpenChange, lang }: {
  children: React.ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
  lang: Lang
}) {
  const locale = { locale: lang }
  const [active, setActive] = useState(0)
  const id = useId()
  const tabs = [
    [m.ui_guide_example, CardExample],
    [m.ui_guide_nodes_title, CardTypes],
    [m.ui_guide_badges_title, BadgeLegend],
  ] as const
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="guide-dialog w-[min(780px,calc(100vw-2rem))]" aria-describedby={undefined} closeLabel={m.ui_guide_overlay_close({}, locale)}>
        <DialogHeader><DialogTitle>{m.ui_manual_title({}, locale)}</DialogTitle></DialogHeader>
        <div role="tablist" aria-label={m.ui_manual_title({}, locale)} className="flex border-b border-border px-2">
          {tabs.map(([label], index) => (
            <button key={index} type="button" role="tab" id={id + 'tab' + index}
              aria-controls={id + 'panel' + index} aria-selected={active === index}
              tabIndex={active === index ? 0 : -1}
              className="flex-1 border-b-2 border-transparent py-3 text-xs font-medium text-muted-foreground aria-selected:border-sky-700 aria-selected:text-sky-800 sm:text-sm"
              onClick={() => setActive(index)}
              onKeyDown={event => {
                const next = {
                  Home: 0,
                  End: tabs.length - 1,
                  ArrowRight: (index + 1) % tabs.length,
                  ArrowLeft: (index + tabs.length - 1) % tabs.length,
                }[event.key]
                if (next === undefined) return
                event.preventDefault()
                setActive(next)
                document.getElementById(id + 'tab' + next)?.focus()
              }}
            >{label({}, locale)}</button>
          ))}
        </div>
        {tabs.map(([, Panel], index) => (
          <div key={index} role="tabpanel" id={id + 'panel' + index} aria-labelledby={id + 'tab' + index}
            hidden={index !== active} tabIndex={0} className="h-[min(476px,65dvh)] min-h-0 overflow-auto overscroll-contain p-4 sm:px-6">
            {index === active && <div className="grid min-h-full content-center"><Panel lang={lang} /></div>}
          </div>
        ))}
        <a href={'/' + LANG_KEY[lang] + '/guide/intro'} onClick={() => onOpenChange(false)}
          className="border-t border-border px-5 py-3 text-center text-sm font-semibold text-sky-800 hover:underline">
          {m.ui_intro_link({}, locale)}
        </a>
      </DialogContent>
    </Dialog>
  )
}
