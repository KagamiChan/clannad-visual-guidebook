import {
  ChevronRight,
  BadgeCheck,
  Check,
  Circle,
  MessageSquareText,
  Minus,
  Plus,
} from 'lucide-react'
import { FlowchartNodeCard, KeyChoiceBadge, trapOutline } from './flowchart-node-card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'
import { manifest } from './manifest'

const marks = manifest.assets?.eventMarks ?? []

export function GuideDialog({
  children,
  open,
  onOpenChange,
  lang,
}: {
  children: React.ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
  lang: Lang
}) {
  const locale = { locale: lang }
  const lookup = (id: string, fallback = '') => coreValue(lang, id, fallback)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        className="guide-dialog"
        closeLabel={m.ui_guide_overlay_close({}, { locale: lang })}
      >
        <DialogHeader>
          <DialogTitle id="guide-overlay-title">
            {m.ui_manual_title({}, { locale: lang })}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 overflow-auto px-5 pt-4 pb-5">
          <section className="quick-start rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm">
            <h2 className="font-semibold text-sky-900">{m.ui_quick_start({}, locale)}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 marker:text-sky-700">
              {[m.ui_quick_plan, m.ui_quick_menu, m.ui_quick_save, m.ui_quick_shield].map((line, i) =>
                <li key={i}>{line({}, locale)}</li>)}
            </ul>
          </section>
          <section>
            <h2 className="mb-3 font-semibold text-sky-900">{m.ui_chart_legend({}, locale)}</h2>
            <h3 className="m-0 mb-2 text-[0.78rem] font-semibold tracking-[0.03em] text-muted-foreground">
              {m.ui_guide_nodes_title({}, { locale: lang })}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-2.5 gap-y-2">
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-full border border-[#1c3d5c] bg-[linear-gradient(135deg,#28547d_0%,#1d3e5e_100%)] px-2 py-1 text-center text-[0.74rem] font-semibold text-[#fcfdff] shadow-[var(--shadow-card)]">
                  {m.ui_kinds_date({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_date({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#b5d4ea] border-l-4 border-l-[#256aa8] bg-[#f4f9fe] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_selection({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#d4e0ea] border-l-4 border-l-[#4a9a70] bg-white px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_option({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_option({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border-[1.5px] border-dashed border-[#ddb054] bg-[#fffcf2] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_condition({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_condition({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#561f2e] border-l-4 border-l-[#eab062] bg-[linear-gradient(135deg,#7c3548_0%,#602535_100%)] px-2 py-1 text-center text-[0.74rem] font-semibold text-[#fffafb] shadow-[var(--shadow-card)]">
                  {m.ui_kinds_quit({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_quit({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem]">
                <span className="min-w-[4.5rem] shrink-0 rounded-lg bg-[#1b5245] px-2 py-1 text-white">{m.ui_positive_ending({}, { locale: lang })}</span>
                <span>{m.ui_positive_desc({}, locale)}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem]">
                <span className="min-w-[4.5rem] shrink-0 rounded-lg border border-[#e4d5b0] bg-[#fcfaf2] px-2 py-1 text-[#4d4026]">
                  {m.ui_condition_branch_of({}, locale)}
                </span>
                <span>{m.ui_prior_desc({}, locale)}</span>
              </div>
            </div>
          </section>

          <section>
            <h3 className="m-0 mb-2 text-[0.78rem] font-semibold tracking-[0.03em] text-muted-foreground">
              {m.ui_guide_badges_title({}, { locale: lang })}
            </h3>
            <div
              className="flex flex-wrap gap-x-4 gap-y-2 text-[0.82rem] text-foreground"
              aria-label={m.ui_legend_key_label({}, { locale: lang })}
            >
              <span className="inline-flex items-center gap-2">
                <KeyChoiceBadge lang={lang} />
                {m.ui_key_choice_desc({}, locale)}
              </span>
              <span className="inline-flex items-center gap-2">
                <span className={'mx-0.5 shrink-0 rounded-md bg-white px-2 py-1 text-xs ' + trapOutline}>
                  {m.ui_plan_trap({}, locale)}
                </span>
                {m.ui_avoid_desc({}, locale)}
              </span>
              {([
                [m.ui_kinds_jump, m.ui_jump_desc, 'bg-violet-100 text-violet-900'],
                [m.ui_condition_source_short, m.ui_source_desc, 'bg-amber-100 text-amber-900', ' ↗'],
                [m.ui_includes_skipped, m.ui_skipped_desc, 'bg-slate-100 text-slate-800'],
              ] as const).map(([label, description, tone, arrow]) => (
                <span key={tone} className="inline-flex items-center gap-2">
                  <span className={'shrink-0 rounded-md px-2 py-1 text-xs ' + tone}>
                    {label({}, locale)}{arrow}
                  </span>
                  {description({}, locale)}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <Badge variant="enter">
                  <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                  {m.ui_badge_enter({}, { locale: lang })}
                </Badge>
                {m.ui_badge_enter_desc({}, { locale: lang })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Badge variant="exit">
                  <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                  {m.ui_badge_exit({}, { locale: lang })}
                </Badge>
                {m.ui_badge_exit_desc({}, { locale: lang })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Badge variant="untrigger">
                  <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                  {m.ui_badge_untrigger({}, { locale: lang })}
                </Badge>
                {m.ui_badge_untrigger_desc({}, { locale: lang })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#e7d4a2] bg-[#fff9e8] px-2 py-0.5 text-[11px] font-medium text-[#634712]">
                  <EventIcon mark="Basketball" active size={12} className="shrink-0" />
                  <span>{lookup('event.Basketball.label', 'Basketball')}</span>
                </span>
                {m.ui_guide_event_pill_desc({}, { locale: lang })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Badge variant="note">
                  <MessageSquareText size={10} strokeWidth={2.2} aria-hidden="true" />
                  {m.ui_note_short({}, { locale: lang })}
                </Badge>
                {m.ui_guide_note_desc({}, { locale: lang })}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#2b7a52]">
                  <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                </span>
                {m.ui_visited({}, { locale: lang }).replace(/^✓\s*/, '')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-[17px] w-[17px] items-center justify-center rounded-full border border-[#dfb155] bg-[#fdf0cc] text-[#8a580e]">
                  <BadgeCheck size={12} strokeWidth={2.3} aria-hidden="true" />
                </span>
                {m.ui_progress_met({}, { locale: lang })}
              </span>
            </div>
          </section>

          <section>
            <h3 className="m-0 mb-2 text-[0.78rem] font-semibold tracking-[0.03em] text-muted-foreground">
              {m.ui_guide_events_title({}, { locale: lang })}
            </h3>
            <div
              className="event-legend grid grid-cols-1 gap-x-2.5 gap-y-1.5 text-[0.8rem] sm:grid-cols-2"
              aria-label={m.ui_event_legend_label({}, { locale: lang })}
            >
              {marks.map((mark) => (
                <div
                  key={mark}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-soft)] bg-[#f9fbfd] px-2.5 py-1.5"
                >
                  <EventIcon mark={mark} active={true} size={18} className="shrink-0" />
                  <span>{lookup('event.' + mark + '.legendLabel', mark)}</span>
                </div>
              ))}
            </div>
          </section>

          <details className="group border-t border-border pt-3" open>
            <summary className="flex list-none items-center gap-1 cursor-pointer select-none text-[0.82rem] font-semibold text-muted-foreground">
              <ChevronRight size={15} className="group-open:rotate-90" aria-hidden="true" />
              {m.ui_guide_example_toggle({}, { locale: lang })}
            </summary>
            <div className="mt-3 grid items-center gap-y-3 sm:grid-cols-[1.25fr_1fr]">
              <div>
                <div inert>
                  <FlowchartNodeCard lang={lang} kind="selection" visited commentNumber="8"
                    title={m.ui_anatomy_sample_branch({}, locale)}
                    badges={[{ effect: 'enter', label: m.ui_anatomy_sample_badge({}, locale) }]}
                    onPrimary={() => {}} style={{ position: 'relative', width: '100%', cursor: 'default' }} />
                </div>
                <ol className="mt-2 list-decimal pl-6 text-sm">
                  <li>{m.ui_anatomy_sample_opt1({}, locale)}</li>
                  <li>{m.ui_anatomy_sample_opt2({}, locale)}</li>
                </ol>
              </div>
              <div className="grid gap-3">
                {[m.ui_guide_node_selection, m.ui_anatomy_call_badge, m.ui_guide_note_desc].map((label, index) => (
                  <div key={index} className="anatomy-row flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="anatomy-leader" aria-hidden="true" />
                    {label({}, { locale: lang })}
                  </div>
                ))}
              </div>
            </div>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  )
}
