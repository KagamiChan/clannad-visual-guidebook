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
  Diamond,
  Flag,
  GitBranch,
  MessageSquareText,
  Minus,
  Plus,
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
  met?: boolean
}

export type FlowchartNodeCardProps = {
  title: string
  kind: string
  lang: Lang
  conditionBranch?: boolean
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
  'node absolute flex w-[224px] cursor-pointer flex-col justify-center gap-[5px] overflow-visible rounded-[10px] border px-3 py-[9px] text-left leading-[1.38] shadow-[var(--shadow-card)] z-[1] transition-[transform,box-shadow,border-color,opacity] duration-150 ease-out hover:-translate-y-px hover:shadow-[var(--shadow-card-hover)] hover:z-[2]',
  {
    variants: {
      kind: {
        option: 'border-[#cdd9e2] border-l-[3.5px] border-l-[#2b7a62] bg-white text-[#172b38]',
        selection: 'border-[#a4cce0] border-l-4 border-l-[#1e6d94] bg-[#f1f8fd] text-[#142a38]',
        condition: 'border-[1.5px] border-dashed border-[#d49f3f] bg-[#fffbf0] text-[#3d2c0e]',
        condition_branch: 'rounded-[11px] border-[#e2d4b0] bg-[#fcf8ee] text-[#4c3e20] shadow-[0_1px_3px_rgba(74,56,22,0.06)]',
        date: 'rounded-xl border-[#aecae0] bg-[#e6f2fa] px-3.5 py-[9px] text-[#154c6b]',
        quit: 'rounded-xl border-[#e6b9c0] border-l-4 border-l-[#b84656] bg-[#fdf1f3] text-[#7a2432]',
        block: 'border-[#c8bce0] border-l-4 border-l-[#6b5598] bg-[#f8f5fd] text-[#2b2042]',
        jump: 'border-[#c8bce0] border-l-4 border-l-[#6b5598] bg-[#f8f5fd] text-[#2b2042]',
      },
      dateExit: {
        true: 'hover:bg-[#d8eaf7]',
        false: '',
      },
      visited: {
        true: 'border-[#5ea383] shadow-[inset_0_0_0_1px_rgba(36,106,86,0.14),var(--shadow-card)]',
        false: '',
      },
      focused: {
        true: 'z-[3] outline-[2.5px] outline-offset-2 outline-[var(--accent-gold)] shadow-[0_0_0_5px_rgba(201,134,29,0.22),var(--shadow-card-hover)]',
        false: '',
      },
      muted: {
        true: 'opacity-80 saturate-30 shadow-none',
        false: '',
      },
    },
    compoundVariants: [
      { kind: 'option', visited: true, class: 'bg-[#f1faf5]' },
      { kind: 'selection', visited: true, class: 'bg-[#ecf7f5]' },
      { kind: 'condition', visited: true, class: 'border-[#73a98a] bg-[#f8faf0]' },
      { kind: 'condition_branch', visited: true, class: 'border-[#73a98a] bg-[#f5f9ef]' },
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
  | 'date'
  | 'quit'
  | 'block'
  | 'jump'

const KNOWN_KINDS = new Set<string>([
  'option',
  'selection',
  'condition',
  'condition_branch',
  'date',
  'quit',
  'block',
  'jump',
])

const KIND_ICON_COLOR: Record<string, string> = {
  selection: 'text-[#1e6d94]',
  condition: 'text-[#c07f16]',
  condition_branch: 'text-[#b8862e]',
  date: 'text-[#154c6b] mt-0',
  quit: 'text-[#a33848]',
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
    case 'date':
      return <Calendar {...props} />
    case 'quit':
      return positiveEnding ? (
        <Award
          className="mt-[2px] shrink-0 text-[#84601f]"
          size={14}
          strokeWidth={2.1}
          aria-hidden="true"
        />
      ) : (
        <Flag {...props} />
      )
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
  const isPositiveEnding =
    kind === 'quit' &&
    !/\bbad\b/i.test(title) &&
    /\b(good|true|ending)\b/i.test(title)
  const effectiveKind = conditionBranch ? 'condition_branch' : kind
  const cardKind: NodeCardKind = KNOWN_KINDS.has(effectiveKind)
    ? (effectiveKind as NodeCardKind)
    : 'option'

  return (
    <div
      data-node={data?.node}
      data-layer={data?.layer}
      data-order={data?.order}
      data-component={data?.component}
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
          'border-[#dfc58a] border-l-[#c9861d] bg-[linear-gradient(135deg,#fffcf2_0%,#edf7fc_100%)] text-[#164259]',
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
              className="ml-auto inline-flex shrink-0 items-center self-center text-primary"
              aria-hidden="true"
            >
              <ArrowRight size={14} strokeWidth={2.2} />
            </span>
          )}
          {(met || visited) && (
            <span className="ml-auto mt-px inline-flex shrink-0 items-center gap-1 self-start">
              {met && (
                <span
                  className="node-met-mark inline-flex h-[17px] w-[17px] items-center justify-center rounded-full border border-[#d6a84f] bg-[#f8e7bd] text-[#8a5b12]"
                  title={m.ui_progress_met({}, { locale: lang })}
                  aria-label={m.ui_progress_met({}, { locale: lang })}
                >
                  <BadgeCheck size={13} strokeWidth={2.3} aria-hidden="true" />
                </span>
              )}
              {visited && (
                <span
                  className="inline-flex shrink-0 items-center text-[#1f7a55]"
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
                  className="node-event inline-flex items-center gap-1 rounded-full border px-[7px] py-px text-[11px] font-medium leading-[1.35] border-[#dfd0a2] bg-[#fdf7e7] text-[#5c4516]"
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
              className="comment inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[1.35] transition-colors border-[#bad8ea] bg-[#e7f3fa] text-[#1b5a80] hover:bg-[#d8ebf7]"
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
                className="node-jump inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[1.35] transition-colors border-[#cbd5df] bg-[#edf2f7] text-[#3a4f66] hover:bg-[#e0e8f0]"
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
