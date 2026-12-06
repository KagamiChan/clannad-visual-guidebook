import type { CSSProperties } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  Check,
  Circle,
  Diamond,
  Flag,
  GitBranch,
  MessageSquareText,
  Minus,
  Plus,
  Sparkles,
} from 'lucide-react'
import { m, type Lang } from './i18n'

export type FlowchartNodeBadge = {
  effect: string
  label: string
}

export type FlowchartNodeJump = {
  label: string
  onJump: () => void
}

export type FlowchartNodeCardData = {
  node?: string
  layer?: number
  order?: number
  component?: number
  label?: boolean
  met?: boolean
}

export type FlowchartNodeCardProps = {
  title: string
  kind: string
  lang: Lang
  dateExit?: boolean
  visited?: boolean
  met?: boolean
  focused?: boolean
  muted?: boolean
  badges?: FlowchartNodeBadge[]
  asideNotes?: string[]
  commentNumber?: string
  jumps?: FlowchartNodeJump[]
  onPrimary: () => void
  onComment?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  style?: CSSProperties
  data?: FlowchartNodeCardData
}

function NodeKindIcon({ kind }: { kind: string }) {
  const props = {
    className: 'node-kind-ico',
    size: 13,
    strokeWidth: 2,
    'aria-hidden': true as const,
  }
  switch (kind) {
    case 'selection':
      return <GitBranch {...props} />
    case 'condition':
      return <Diamond {...props} />
    case 'date':
      return <Calendar {...props} />
    case 'quit':
      return <Flag {...props} />
    case 'title_badge':
      return <Sparkles {...props} />
    default:
      return null
  }
}

/**
 * The visual card for one flowchart node. Chart layout, zoom and navigation
 * decisions stay in `chart.tsx`; this component only renders the supplied
 * view model and calls back for interaction.
 */
export function FlowchartNodeCard({
  title,
  kind,
  lang,
  dateExit = false,
  visited = false,
  met = false,
  focused = false,
  muted = false,
  badges = [],
  asideNotes = [],
  commentNumber,
  jumps = [],
  onPrimary,
  onComment,
  onMouseEnter,
  onMouseLeave,
  style,
  data,
}: FlowchartNodeCardProps) {
  const hasActions = Boolean(commentNumber) || (!dateExit && jumps.length > 0)
  return (
    <div
      data-node={data?.node}
      data-layer={data?.layer}
      data-order={data?.order}
      data-component={data?.component}
      data-label={data?.label ? 'true' : undefined}
      data-met={data?.met ? 'true' : undefined}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={
        'node ' +
        kind +
        (dateExit ? ' date-exit' : '') +
        (focused ? ' focused' : '') +
        (visited ? ' visited' : '') +
        (met ? ' met' : '') +
        (muted ? ' muted' : '')
      }
      style={style}
    >
      <button className="node-main" onClick={onPrimary}>
        <span className="node-title-row">
          <NodeKindIcon kind={kind} />
          <strong>{title}</strong>
          {dateExit && (
            <span className="node-exit-arrow" aria-hidden="true">
              <ArrowRight size={14} strokeWidth={2.2} />
            </span>
          )}
          {(met || visited) && (
            <span className="node-marks">
              {met && (
                <span
                  className="node-met-mark"
                  title={m.ui_progress_met({}, { locale: lang })}
                  aria-label={m.ui_progress_met({}, { locale: lang })}
                >
                  <BadgeCheck size={14} strokeWidth={2.3} aria-hidden="true" />
                </span>
              )}
              {visited && (
                <span
                  className="node-visited-mark"
                  title={m.ui_visited({}, { locale: lang })}
                  aria-label={m.ui_visited({}, { locale: lang })}
                >
                  <Check size={13} strokeWidth={2.5} />
                </span>
              )}
            </span>
          )}
        </span>
        {!!badges.length && (
          <span className="node-badges">
            {badges.map((badge, badgeIndex) => {
              const effect =
                badge.effect === 'enter'
                  ? m.ui_enter({}, { locale: lang })
                  : badge.effect === 'exit'
                    ? m.ui_exit({}, { locale: lang })
                    : m.ui_untrigger({}, { locale: lang })
              const label = badge.label || effect
              return (
                <i
                  className={badge.effect}
                  key={badgeIndex}
                  title={effect + (badge.label && badge.label !== effect ? ' · ' + badge.label : '')}
                >
                  {badge.effect === 'enter' ? (
                    <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                  ) : badge.effect === 'exit' ? (
                    <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                  ) : (
                    <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                  )}
                  <span>{label}</span>
                </i>
              )
            })}
          </span>
        )}
        {asideNotes.map((note) => (
          <em key={note}>{note}</em>
        ))}
      </button>
      {hasActions && (
        <span className="node-actions">
          {commentNumber && (
            <button
              className="comment"
              aria-label={m.ui_open_comment({}, { locale: lang }) + ' ' + commentNumber}
              onClick={onComment}
            >
              <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
              <span>
                {m.ui_note_short({}, { locale: lang })} {commentNumber}
              </span>
            </button>
          )}
          {!dateExit &&
            jumps.map((jump, jumpIndex) => (
              <button
                className="node-jump"
                key={jumpIndex}
                aria-label={m.ui_jump_to_page({ target: jump.label }, { locale: lang })}
                onClick={jump.onJump}
              >
                <span>{jump.label}</span>
                <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
              </button>
            ))}
        </span>
      )}
    </div>
  )
}
