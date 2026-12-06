import {
  ArrowUpRight,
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
        <div className="guide-dialog-body">
          <section className="guide-section">
            <h3>{m.ui_guide_nodes_title({}, { locale: lang })}</h3>
            <div className="guide-node-grid">
              <div className="guide-node-item">
                <span className="guide-swatch swatch-date">
                  {m.ui_kinds_date({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_date({}, { locale: lang })}</span>
              </div>
              <div className="guide-node-item">
                <span className="guide-swatch swatch-selection">
                  {m.ui_kinds_selection({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
              </div>
              <div className="guide-node-item">
                <span className="guide-swatch swatch-option">
                  {m.ui_kinds_option({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_option({}, { locale: lang })}</span>
              </div>
              <div className="guide-node-item">
                <span className="guide-swatch swatch-condition">
                  {m.ui_kinds_condition({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_condition({}, { locale: lang })}</span>
              </div>
              <div className="guide-node-item">
                <span className="guide-swatch swatch-quit">
                  {m.ui_kinds_quit({}, { locale: lang })}
                </span>
                <span>{m.ui_guide_node_quit({}, { locale: lang })}</span>
              </div>
            </div>
          </section>

          <section className="guide-section">
            <h3>{m.ui_guide_badges_title({}, { locale: lang })}</h3>
            <div className="legend-key" aria-label={m.ui_legend_key_label({}, { locale: lang })}>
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
                <Badge variant="note">
                  <MessageSquareText size={10} strokeWidth={2.2} aria-hidden="true" />
                  {m.ui_note_short({}, { locale: lang })}
                </Badge>
                {m.ui_guide_note_desc({}, { locale: lang })}
              </span>
              <span className="legend-arrows">{m.ui_arrows_desc({}, { locale: lang })}</span>
            </div>
          </section>

          <section className="guide-section">
            <h3>{m.ui_guide_events_title({}, { locale: lang })}</h3>
            <div
              className="event-legend"
              aria-label={m.ui_event_legend_label({}, { locale: lang })}
            >
              {marks.map((mark) => (
                <div key={mark}>
                  <EventIcon mark={mark} active={true} size={20} />
                  <EventIcon mark={mark} active={false} size={20} />
                  <span>{lookup('event.' + mark + '.legendLabel', mark)}</span>
                </div>
              ))}
            </div>
          </section>

          <details className="guide-example" open>
            <summary>{m.ui_guide_example_toggle({}, { locale: lang })}</summary>
            <div className="guide-anatomy">
              <div className="anatomy-row anatomy-row-first">
                <div className="anatomy-card-part anatomy-part-head">
                  <span className="anatomy-title-line">
                    <GitBranch
                      className="node-kind-ico"
                      size={13}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <strong>{m.ui_anatomy_sample_branch({}, { locale: lang })}</strong>
                    <span className="node-visited-mark" aria-hidden="true">
                      <Check size={13} strokeWidth={2.5} />
                    </span>
                  </span>
                </div>
                <div className="anatomy-callout">
                  <span className="anatomy-leader" aria-hidden="true" />
                  <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
                </div>
              </div>
              <div className="anatomy-row">
                <div className="anatomy-card-part anatomy-part-badges">
                  <span className="anatomy-badges">
                    <Badge variant="enter">
                      <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                      <span>{m.ui_anatomy_sample_badge({}, { locale: lang })}</span>
                    </Badge>
                    <Badge variant="exit">
                      <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                      <span>{m.ui_badge_exit({}, { locale: lang })}</span>
                    </Badge>
                  </span>
                </div>
                <div className="anatomy-callout">
                  <span className="anatomy-leader" aria-hidden="true" />
                  <span>{m.ui_anatomy_call_badge({}, { locale: lang })}</span>
                </div>
              </div>
              <div className="anatomy-row anatomy-row-last">
                <div className="anatomy-card-part anatomy-part-actions">
                  <span className="anatomy-action-pills">
                    <span className="pill-note">
                      <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
                      <span>{m.ui_note_short({}, { locale: lang })} 8</span>
                    </span>
                    <span className="pill-jump">
                      <span>{m.ui_anatomy_sample_opt2({}, { locale: lang })}</span>
                      <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </span>
                </div>
                <div className="anatomy-callout">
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
