import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  Circle,
  GitBranch,
  MessageSquareText,
  Minus,
  Plus,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'
import { manifest } from './manifest'

const marks = manifest.assets?.eventMarks ?? []

export function GuideDialog({
  open,
  onOpenChange,
  lang,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lang: Lang
}) {
  const lookup = (id: string, fallback = '') => coreValue(lang, id, fallback)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="guide-dialog"
        closeLabel={m.ui_guide_overlay_close({}, { locale: lang })}
      >
        <DialogHeader>
          <DialogTitle id="guide-overlay-title">
            {m.ui_manual_title({}, { locale: lang })}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3.5 overflow-auto px-5 pt-4 pb-5">
          <section>
            <h3 className="m-0 mb-2 text-[0.78rem] font-semibold tracking-[0.03em] text-muted-foreground">
              {m.ui_guide_nodes_title({}, { locale: lang })}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(195px,1fr))] gap-x-2.5 gap-y-1.5">
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-full border border-[#1a3a30] bg-[linear-gradient(135deg,#234b3f_0%,#1a3b31_100%)] px-2 py-1 text-center text-[0.74rem] font-semibold text-[#fffdf4] shadow-[var(--shadow-card)]">
                  {m.ui_kinds_date({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_date({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#a3c4ce] border-l-4 border-l-[#2f7787] bg-[#f3f9fb] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_selection({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#cdd6c4] border-l-4 border-l-[#6c9777] bg-[#fffef9] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_option({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_option({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border-[1.5px] border-dashed border-[#cfa85e] bg-[#fffbf0] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_condition({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_condition({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#c0b1d1] border-l-4 border-l-[#7b629b] bg-[#f8f4fd] px-2 py-1 text-center text-[0.74rem] font-semibold text-foreground shadow-[var(--shadow-card)]">
                  {m.ui_kinds_title_badge({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_event({}, { locale: lang })}</span>
              </div>
              <div className="flex items-center gap-2 text-[0.82rem] text-foreground">
                <span className="min-w-[4.5rem] shrink-0 rounded-[7px] border border-[#4e1c22] border-l-4 border-l-[#e0a64b] bg-[linear-gradient(135deg,#6d2c33_0%,#541f25_100%)] px-2 py-1 text-center text-[0.74rem] font-semibold text-[#fffaf5] shadow-[var(--shadow-card)]">
                  {m.ui_kinds_quit({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_quit({}, { locale: lang })}</span>
              </div>
            </div>
          </section>

          <section>
            <h3 className="m-0 mb-2 text-[0.78rem] font-semibold tracking-[0.03em] text-muted-foreground">
              {m.ui_guide_badges_title({}, { locale: lang })}
            </h3>
            <div
              className="flex flex-wrap gap-x-4 gap-y-1.5 text-[0.82rem] text-foreground"
              aria-label={m.ui_legend_key_label({}, { locale: lang })}
            >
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
                <span className="inline-flex items-center gap-1 rounded-full border border-[#dfd0a2] bg-[#fdf7e7] px-2 py-0.5 text-[11px] font-medium text-[#5c4516]">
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
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#3c7c4c]">
                  <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                </span>
                {m.ui_visited({}, { locale: lang }).replace(/^✓\s*/, '')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-[17px] w-[17px] items-center justify-center rounded-full border border-[#d6a84f] bg-[#f8e7bd] text-[#8a5b12]">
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
                  className="flex items-center gap-2 rounded-[7px] border border-[#e3d9b8] bg-[#fffdf5] px-2.5 py-1.5"
                >
                  <EventIcon mark={mark} active={true} size={18} className="shrink-0" />
                  <span>{lookup('event.' + mark + '.legendLabel', mark)}</span>
                </div>
              ))}
            </div>
          </section>

          <details className="border-t border-border pt-2.5" open>
            <summary className="cursor-pointer select-none text-[0.82rem] font-semibold text-muted-foreground">
              {m.ui_guide_example_toggle({}, { locale: lang })}
            </summary>
            <div className="mt-2.5 flex flex-col">
              <div className="anatomy-row grid grid-cols-1 items-center sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                <div className="rounded-t-[9px] border border-b-0 border-[#a3c4ce] border-l-4 border-l-[#2f7787] bg-[#f3f9fb] px-3 pt-2.5 pb-1.5 shadow-[var(--shadow-card)]">
                  <span className="flex w-full items-center gap-1.5">
                    <GitBranch
                      className="shrink-0 text-[#2f7787]"
                      size={13}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <strong className="flex-1 text-[0.88rem] font-semibold text-foreground">
                      {m.ui_anatomy_sample_branch({}, { locale: lang })}
                    </strong>
                    <span className="inline-flex shrink-0 items-center text-[#3c7c4c]" aria-hidden="true">
                      <Check size={13} strokeWidth={2.5} />
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2 py-1 pl-2.5 text-[0.79rem] text-muted-foreground sm:py-0 sm:pl-0">
                  <span className="anatomy-leader" aria-hidden="true" />
                  <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
                </div>
              </div>
              <div className="anatomy-row grid grid-cols-1 items-center sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                <div className="border-x border-[#a3c4ce] border-l-4 border-l-[#2f7787] bg-[#f3f9fb] px-3 py-1.5">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <Badge variant="enter">
                      <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                      <span>{m.ui_anatomy_sample_badge({}, { locale: lang })}</span>
                    </Badge>
                    <Badge variant="exit">
                      <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                      <span>{m.ui_badge_exit({}, { locale: lang })}</span>
                    </Badge>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#dfd0a2] bg-[#fdf7e7] px-[7px] py-px text-[11px] font-medium text-[#5c4516]">
                      <EventIcon mark="Basketball" active size={12} className="shrink-0" />
                      <span>{lookup('event.Basketball.label', 'Basketball')}</span>
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2 py-1 pl-2.5 text-[0.79rem] text-muted-foreground sm:py-0 sm:pl-0">
                  <span className="anatomy-leader" aria-hidden="true" />
                  <span>{m.ui_anatomy_call_badge({}, { locale: lang })}</span>
                </div>
              </div>
              <div className="anatomy-row grid grid-cols-1 items-center sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                <div className="rounded-b-[9px] border border-t-0 border-[#a3c4ce] border-l-4 border-l-[#2f7787] bg-[#f3f9fb] px-3 pt-1.5 pb-2.5 shadow-[var(--shadow-card)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#bfd4e6] bg-[#e6f0f8] px-2 py-0.5 text-[0.72rem] font-medium text-[#265886]">
                      <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
                      <span>{m.ui_note_short({}, { locale: lang })} 8</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#cbd5df] bg-[#edf2f7] px-2 py-0.5 text-[0.72rem] font-medium text-[#3a4f66]">
                      <span>{m.ui_anatomy_sample_opt2({}, { locale: lang })}</span>
                      <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2 py-1 pl-2.5 text-[0.79rem] text-muted-foreground sm:py-0 sm:pl-0">
                  <span className="anatomy-leader" aria-hidden="true" />
                  <span>{m.ui_guide_note_desc({}, { locale: lang })}</span>
                </div>
              </div>
            </div>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  )
}
