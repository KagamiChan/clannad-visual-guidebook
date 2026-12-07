import type { CSSProperties } from 'react'
import { cva } from 'class-variance-authority'
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BadgeCheck,
  Calendar,
  Check,
  Circle,
  CornerDownRight,
  CornerUpLeft,
  Diamond,
  Flag,
  GitBranch,
  MessageSquareText,
  Minus,
  Plus,
  Sparkles,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'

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
  conditionBranch?: boolean
  eventReturn?: boolean
  dateExit?: boolean
  includesSkipped?: boolean
  visited?: boolean
  met?: boolean
  focused?: boolean
  muted?: boolean
  badges?: FlowchartNodeBadge[]
  events?: string[]
  asideNotes?: string[]
  commentNumber?: string
  sourceLink?: FlowchartNodeJump
  jumps?: FlowchartNodeJump[]
  onPrimary: () => void
  onComment?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  style?: CSSProperties
  data?: FlowchartNodeCardData
}

const nodeCardVariants = cva(
  'node absolute flex w-[224px] cursor-pointer flex-col justify-center gap-[5px] overflow-visible rounded-[9px] border px-3 py-[9px] text-left leading-[1.38] shadow-[var(--shadow-card)] z-[1] transition-[transform,box-shadow,border-color,opacity] duration-150 ease-out hover:-translate-y-px hover:shadow-[var(--shadow-card-hover)] hover:z-[2]',
  {
    variants: {
      kind: {
        option: 'border-[#cdd6c4] border-l-[3px] border-l-[#6c9777] bg-[#fffef9]',
        selection: 'border-[#a3c4ce] border-l-4 border-l-[#2f7787] bg-[#f3f9fb]',
        condition: 'border-[1.5px] border-dashed border-[#cfa85e] bg-[#fffbf0]',
        condition_branch: 'rounded-[11px] border-[#dfd2b0] bg-[#fcf9f0] text-[#4f432b] shadow-[0_1px_3px_rgba(68,54,28,0.06)]',
        event_return: 'rounded-[11px] border-[#1f4f42] border-l-4 border-l-[#7cc9a6] bg-[linear-gradient(135deg,#255447_0%,#1c4237_100%)] text-[#f7fdf9] shadow-[0_3px_10px_rgba(27,66,55,0.20)]',
        date: 'rounded-[14px] border-[#1a3a30] bg-[linear-gradient(135deg,#234b3f_0%,#1a3b31_100%)] px-3.5 py-[9px] text-[#fffdf4] shadow-[0_3px_10px_rgba(27,59,49,0.22)]',
        quit: 'rounded-[11px] border-[#4e1c22] border-l-4 border-l-[#e0a64b] bg-[linear-gradient(135deg,#6d2c33_0%,#541f25_100%)] text-[#fffaf5] shadow-[0_3px_10px_rgba(86,32,39,0.22)]',
        title_badge: 'border-[#c0b1d1] border-l-4 border-l-[#7b629b] bg-[#f8f4fd]',
        block: 'border-[#c0b1d1] border-l-4 border-l-[#7b629b] bg-[#f8f4fd]',
        jump: 'border-[#c0b1d1] border-l-4 border-l-[#7b629b] bg-[#f8f4fd]',
      },
      dateExit: {
        true: 'hover:bg-[linear-gradient(135deg,#295749_0%,#1f463a_100%)]',
        false: '',
      },
      visited: {
        true: 'border-[#6ea47c] shadow-[inset_0_0_0_1px_rgba(60,124,76,0.14),var(--shadow-card)]',
        false: '',
      },
      focused: {
        true: 'z-[3] outline-[2.5px] outline-offset-2 outline-[var(--accent-gold)] shadow-[0_0_0_5px_rgba(193,122,37,0.18),var(--shadow-card-hover)]',
        false: '',
      },
      muted: {
        true: 'opacity-48',
        false: '',
      },
    },
    compoundVariants: [
      { kind: 'option', visited: true, class: 'bg-[#f4fbf2]' },
      { kind: 'selection', visited: true, class: 'bg-[#eef8f5]' },
      { kind: 'condition', visited: true, class: 'border-[#82a878] bg-[#f9faee]' },
      { kind: 'condition_branch', visited: true, class: 'border-[#82a878] bg-[#f6f9ed]' },
    ],
    defaultVariants: {
      kind: 'option',
      dateExit: false,
      visited: false,
      focused: false,
      muted: false,
    },
  },
)

type NodeCardKind =
  | 'option'
  | 'selection'
  | 'condition'
  | 'condition_branch'
  | 'event_return'
  | 'date'
  | 'quit'
  | 'title_badge'
  | 'block'
  | 'jump'

const KNOWN_KINDS = new Set<string>([
  'option',
  'selection',
  'condition',
  'condition_branch',
  'event_return',
  'date',
  'quit',
  'title_badge',
  'block',
  'jump',
])

const KIND_ICON_COLOR: Record<string, string> = {
  selection: 'text-[#2f7787]',
  condition: 'text-[#b87c1e]',
  condition_branch: 'text-[#b88c38]',
  event_return: 'text-[#8ee0ba]',
  date: 'text-[#e8ba62] mt-0',
  quit: 'text-[#f0bc68]',
  title_badge: 'text-[#7b629b]',
}

function NodeKindIcon({ kind, positiveEnding }: { kind: string; positiveEnding?: boolean }) {
  const props = {
    className: cn('mt-[3px] shrink-0 opacity-88', KIND_ICON_COLOR[kind]),
    size: 13,
    strokeWidth: 2,
    'aria-hidden': true as const,
  }
  switch (kind) {
    case 'selection':
      return <GitBranch {...props} />
    case 'condition':
      return <Diamond {...props} />
    case 'condition_branch':
      return <CornerDownRight {...props} />
    case 'event_return':
      return <CornerUpLeft {...props} />
    case 'date':
      return <Calendar {...props} />
    case 'quit':
      return positiveEnding ? (
        <Award
          className="mt-[2px] shrink-0 text-[#f3ca63]"
          size={14}
          strokeWidth={2.1}
          aria-hidden="true"
        />
      ) : (
        <Flag {...props} />
      )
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
  conditionBranch = false,
  eventReturn = false,
  dateExit = false,
  includesSkipped = false,
  visited = false,
  met = false,
  focused = false,
  muted = false,
  badges = [],
  events = [],
  asideNotes = [],
  commentNumber,
  sourceLink,
  jumps = [],
  onPrimary,
  onComment,
  onMouseEnter,
  onMouseLeave,
  style,
  data,
}: FlowchartNodeCardProps) {
  const hasActions = Boolean(commentNumber) || Boolean(sourceLink) || (!dateExit && jumps.length > 0)
  const isDarkSurface = kind === 'date' || kind === 'quit' || eventReturn
  const isPositiveEnding =
    !eventReturn &&
    kind === 'quit' &&
    !/\bbad\b/i.test(title) &&
    /\b(good|true|ending)\b/i.test(title)
  const effectiveKind = eventReturn ? 'event_return' : conditionBranch ? 'condition_branch' : kind
  const cardKind: NodeCardKind = KNOWN_KINDS.has(effectiveKind)
    ? (effectiveKind as NodeCardKind)
    : 'option'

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
      onClick={(event) => {
        if ((event.target as Element).closest('button')) return
        onPrimary()
      }}
      className={cn(
        nodeCardVariants({
          kind: cardKind,
          dateExit: kind === 'date' && dateExit,
          visited,
          focused,
          muted,
        }),
        isPositiveEnding &&
          'border-[#1b4638] border-l-[#f0c351] bg-[linear-gradient(135deg,#255c4a_0%,#1b4537_100%)] text-[#fffdf4] shadow-[0_3px_12px_rgba(27,69,55,0.24)]',
        kind,
        dateExit && 'date-exit',
        focused && 'focused',
        visited && 'visited',
        met && 'met',
        muted && 'muted',
      )}
      style={style}
    >
      <button
        type="button"
        className="node-main flex w-full cursor-pointer flex-col justify-center gap-[5px] border-0 bg-transparent p-0 text-left text-inherit hover:bg-transparent"
        onClick={onPrimary}
      >
        <span
          className={cn(
            'flex w-full gap-1.5',
            kind === 'date' ? 'items-center' : 'items-start',
          )}
        >
          <NodeKindIcon kind={effectiveKind} positiveEnding={isPositiveEnding} />
          <strong
            className={cn(
              'flex-1 text-[14px] leading-[1.38] tracking-[-0.005em] [overflow-wrap:anywhere]',
              conditionBranch ? 'font-medium' : 'font-semibold',
            )}
          >
            {title}
          </strong>
          {dateExit && (
            <span
              className="ml-auto inline-flex shrink-0 items-center self-center text-[#f0c36d]"
              aria-hidden="true"
            >
              <ArrowRight size={14} strokeWidth={2.2} />
            </span>
          )}
          {(met || visited) && (
            <span className="ml-auto mt-px inline-flex shrink-0 items-center gap-1 self-start">
              {met && (
                <span
                  className={cn(
                    'node-met-mark inline-flex h-[17px] w-[17px] items-center justify-center rounded-full border',
                    isDarkSurface
                      ? 'border-[#f0c979]/55 bg-[#f0c979]/22 text-[#fff5df]'
                      : 'border-[#d6a84f] bg-[#f8e7bd] text-[#8a5b12]',
                  )}
                  title={m.ui_progress_met({}, { locale: lang })}
                  aria-label={m.ui_progress_met({}, { locale: lang })}
                >
                  <BadgeCheck size={13} strokeWidth={2.3} aria-hidden="true" />
                </span>
              )}
              {visited && (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center',
                    isDarkSurface ? 'text-[#bfe4c6]' : 'text-[#3c7c4c]',
                  )}
                  title={m.ui_visited({}, { locale: lang })}
                  aria-label={m.ui_visited({}, { locale: lang })}
                >
                  <Check size={13} strokeWidth={2.5} />
                </span>
              )}
            </span>
          )}
        </span>
        {(badges.length > 0 || events.length > 0 || includesSkipped) && (
          <span className="flex flex-wrap gap-1">
            {includesSkipped && (
              <Badge
                variant="untrigger"
                className="px-[7px] py-px"
                title={m.ui_includes_skipped({}, { locale: lang })}
              >
                <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                <span>{m.ui_includes_skipped({}, { locale: lang })}</span>
              </Badge>
            )}
            {badges.map((badge, badgeIndex) => {
              const effect =
                badge.effect === 'enter'
                  ? m.ui_enter({}, { locale: lang })
                  : badge.effect === 'exit'
                    ? m.ui_exit({}, { locale: lang })
                    : m.ui_untrigger({}, { locale: lang })
              const variant =
                badge.effect === 'enter'
                  ? 'enter'
                  : badge.effect === 'exit'
                    ? 'exit'
                    : 'untrigger'
              const label = badge.label || effect
              return (
                <Badge
                  key={badgeIndex}
                  variant={variant}
                  className="px-[7px] py-px"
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
                </Badge>
              )
            })}
            {events.map((mark) => {
              const label = coreValue(lang, 'event.' + mark + '.label', mark)
              return (
                <span
                  key={mark}
                  className={cn(
                    'node-event inline-flex items-center gap-1 rounded-full border px-[7px] py-px text-[11px] font-medium leading-[1.35]',
                    isDarkSurface
                      ? 'border-[#f0c979]/40 bg-[#f0c979]/18 text-[#fff6e0]'
                      : 'border-[#dfd0a2] bg-[#fdf7e7] text-[#5c4516]',
                  )}
                  title={label}
                >
                  <EventIcon mark={mark} active size={13} className="shrink-0" />
                  <span>{label}</span>
                </span>
              )
            })}
          </span>
        )}
        {asideNotes.map((note) => (
          <em key={note} className="not-italic text-[11px] text-muted-foreground">
            {note}
          </em>
        ))}
      </button>
      {hasActions && (
        <span className="node-actions mt-px flex flex-wrap gap-[5px]">
          {commentNumber && (
            <button
              type="button"
              className={cn(
                'comment inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[1.35] transition-colors',
                isDarkSurface
                  ? 'border-[#fff8e0]/32 bg-[#fffdf4]/14 text-[#fff9eb] hover:bg-[#fffdf4]/24'
                  : 'border-[#bfd4e6] bg-[#e6f0f8] text-[#265886] hover:bg-[#d9e9f5]',
              )}
              aria-label={m.ui_open_comment({}, { locale: lang }) + ' ' + commentNumber}
              onClick={onComment}
            >
              <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
              <span>
                {m.ui_note_short({}, { locale: lang })} {commentNumber}
              </span>
            </button>
          )}
          {sourceLink && (
            <button
              type="button"
              className="node-source inline-flex items-center gap-1 rounded-full border border-[#dfca97] bg-[#fdf4dd] px-2 py-0.5 text-[11px] font-medium leading-[1.35] text-[#7a5414] transition-colors hover:bg-[#f9e9c0]"
              aria-label={m.ui_jump_to_page({ target: sourceLink.label }, { locale: lang })}
              onClick={sourceLink.onJump}
            >
              <span>{sourceLink.label}</span>
              <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
          {!dateExit &&
            jumps.map((jump, jumpIndex) => (
              <button
                type="button"
                className={cn(
                  'node-jump inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[1.35] transition-colors',
                  isDarkSurface
                    ? 'border-[#fff0d6]/34 bg-[#fffaf0]/14 text-[#fff5e6] hover:bg-[#fffaf0]/24'
                    : 'border-[#cbd5df] bg-[#edf2f7] text-[#3a4f66] hover:bg-[#e0e8f0]',
                )}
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
