import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { BadgeCheck, Check, Circle, Sparkles, MessageSquareText, Minus, Plus, RotateCcw } from 'lucide-react'
import { LightOrbMark } from './brand'
import { FlowchartNodeCard, KeyChoiceBadge, trapOutline } from './flowchart-node-card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EventIcon } from './icons'
import { coreValue, LANG_KEY, m, type Lang } from './i18n'
import { manifest, sectionLink } from './manifest'

function CardTypes({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-xs sm:text-sm">
      {([
        [m.ui_kinds_date, m.ui_guide_node_date, 'rounded-full bg-[#22496e] text-white'],
        [m.ui_kinds_selection, m.ui_guide_node_selection, 'border-l-4 border-l-[#256aa8] bg-[#f4f9fe]'],
        [m.ui_kinds_option, m.ui_guide_node_option, 'border-l-4 border-l-[#4a9a70] bg-white'],
        [m.ui_kinds_event, m.ui_guide_node_event, 'border-slate-300 bg-slate-50 text-slate-700', <Sparkles size={13} aria-hidden />],
        [m.ui_kinds_orb, m.ui_guide_node_orb, 'border-[#e6c373] bg-[#fff8e5] text-[#754911]', <LightOrbMark size={16} />],
        [m.ui_kinds_condition, m.ui_guide_node_condition, 'border-dashed border-[#ddb054] bg-[#fffcf2]'],
        [m.ui_condition_branch_of, m.ui_prior_desc, 'border-[#e4d5b0] bg-[#fcfaf2] text-[#4d4026]'],
        [m.ui_kinds_jump, m.ui_jump_desc, 'border-l-4 border-l-[#7b5ea8] bg-[#f8f5fd]'],
        [m.ui_positive_ending, m.ui_positive_desc, 'border-l-4 border-l-[#f2c85b] bg-[#1b5245] text-white'],
        [m.ui_guide_negative, m.ui_guide_node_quit, 'border-l-4 border-l-[#eab062] bg-[#602535] text-white'],
      ] as const).map(([name, description, color, icon]) => (
        <div key={color}>
          <dt className={'flex w-fit items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold shadow-xs ' + color}>
            {icon}{name({}, locale)}
          </dt>
          <dd className="mt-1 text-muted-foreground">{description({}, locale)}</dd>
        </div>
      ))}
    </dl>
  )
}

function BadgeLegend({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const entries = [
    [<Badge variant="enter"><Plus size={12} />{m.ui_badge_enter({}, locale)}</Badge>, m.ui_badge_enter_desc],
    [<Badge variant="exit"><Minus size={12} />{m.ui_badge_exit({}, locale)}</Badge>, m.ui_badge_exit_desc],
    [<KeyChoiceBadge lang={lang} />, m.ui_key_choice_desc],
    [<span className={'mx-0.5 shrink-0 rounded-md bg-white px-2 py-1 text-xs ' + trapOutline}>
      {m.ui_plan_trap({}, locale)}
    </span>, m.ui_avoid_desc],
    [<Badge variant="untrigger"><Circle size={8} />{m.ui_badge_untrigger({}, locale)}</Badge>, m.ui_badge_untrigger_desc],
    [<Badge variant="untrigger" className="whitespace-normal">{m.ui_includes_skipped({}, locale)}</Badge>, m.ui_skipped_desc],
    [<Badge className="bg-amber-100 text-amber-900">{m.ui_condition_source_short({}, locale)} ↗</Badge>, m.ui_source_desc],
    [<Badge className="bg-violet-100 text-violet-900">{m.ui_kinds_jump({}, locale)}</Badge>, m.ui_jump_desc],
    [<Badge variant="note"><MessageSquareText size={12} />{m.ui_note_short({}, locale)}</Badge>, m.ui_guide_note_desc],
    [<Badge className="bg-amber-50 text-amber-900"><EventIcon mark="Basketball" active size={13} />
      {coreValue(lang, 'event.Basketball.label', 'Basketball')}</Badge>, m.ui_guide_event_pill_desc],
  ] as const
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-muted-foreground sm:gap-y-3">
      {entries.map(([badge, describe]) => (
        <div key={describe({}, locale)} className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
          {badge}
          <span>{describe({}, locale)}</span>
        </div>
      ))}
      <div className="flex items-center gap-1"><Check size={16} className="text-green-700" />{m.ui_visited({}, locale).replace(/^✓\s*/, '')}</div>
      <div className="flex items-center gap-1"><BadgeCheck size={16} className="shrink-0 rounded-full bg-amber-100 text-amber-800" />{m.ui_progress_met({}, locale)}</div>
      <div className="col-span-2 flex items-center gap-1"><RotateCcw size={15} className="text-violet-700" />{m.ui_chapter_return({}, locale)}</div>
    </div>
  )
}

function CardExample({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[2fr_3fr]">
      <div inert>
        <FlowchartNodeCard lang={lang} kind="selection" visited commentNumber="8"
          title={m.ui_anatomy_sample_branch({}, locale)} events={['Basketball']}
          badges={[{ effect: 'enter', label: m.ui_anatomy_sample_badge({}, locale) }]}
          onPrimary={() => {}} style={{ position: 'relative', width: '100%', cursor: 'default' }} />
      </div>
      <ol className="grid gap-3 text-sm">
        {[m.ui_anatomy_header, m.ui_anatomy_call_badge, m.ui_anatomy_drawer].map((line, index) => (
          <li key={index} className="flex gap-2">
            <span className="text-base leading-5 text-sky-800">{'①②③'[index]}</span>
            {line({}, locale)}
          </li>
        ))}
      </ol>
    </div>
  )
}

export function GuideIntro({ lang }: { lang: Lang }) {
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
          <h2>{m.ui_guide_nodes_title({}, locale)}</h2>
          <p className="mb-4">{m.ui_quick_menu({}, locale)} {m.ui_quick_shield({}, locale)}</p>
          <CardTypes lang={lang} />
        </section>
        <section>
          <h2>{m.ui_guide_badges_title({}, locale)}</h2>
          <BadgeLegend lang={lang} />
        </section>
        <section>
          <h2>{m.ui_guide_events_title({}, locale)}</h2>
          <ul className="event-legend grid gap-2 sm:grid-cols-2">
            {manifest.assets?.eventMarks?.map(mark => (
              <li key={mark} className="flex items-center gap-2 rounded-lg border border-[var(--border-soft)] bg-slate-50 px-3 py-2">
                <EventIcon mark={mark} active size={20} />
                {coreValue(lang, 'event.' + mark + '.legendLabel', mark)}
              </li>
            ))}
          </ul>
        </section>
        <section className="border-t border-[var(--border-soft)] pt-5">
          <h2>{m.ui_companion_title({}, locale)}</h2>
          <p>{m.ui_quick_plan({}, locale)}</p>
          <p className="mt-2">{m.ui_quick_save({}, locale)}</p>
        </section>
        <Link className="w-fit rounded-lg bg-sky-800 px-4 py-2.5 font-semibold text-white no-underline hover:bg-sky-900"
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
  const tabs = [m.ui_guide_nodes_title, m.ui_guide_badges_title, m.ui_guide_example]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="guide-dialog" aria-describedby={undefined} closeLabel={m.ui_guide_overlay_close({}, locale)}>
        <DialogHeader><DialogTitle>{m.ui_manual_title({}, locale)}</DialogTitle></DialogHeader>
        <div role="tablist" aria-label={m.ui_manual_title({}, locale)} className="flex border-b border-border px-2">
          {tabs.map((label, index) => (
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
        {[CardTypes, BadgeLegend, CardExample].map((Panel, index) => (
          <div key={index} role="tabpanel" id={id + 'panel' + index} aria-labelledby={id + 'tab' + index}
            hidden={index !== active} tabIndex={0} className="overflow-auto p-3 sm:p-5">
            {index === active && <Panel lang={lang} />}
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
