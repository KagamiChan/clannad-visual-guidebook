import type { CSSProperties } from 'react'
import { cva } from 'class-variance-authority'
import {
  RotateCcw,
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
  replay?: boolean
  dateExit?: boolean
  includesSkipped?: boolean
  visited?: boolean
  met?: boolean
  focused?: boolean
  focusSeq?: number
  planner?: 'path' | 'critical' | 'trap'
  filterMatch?: boolean
  muted?: boolean | 'strong'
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

export const trapOutline = 'outline-2 outline-dashed outline-[#af5163] outline-offset-1'

export function KeyChoiceBadge({ lang, className }: { lang: Lang; className?: string }) {
  return (
    <span className={cn('shrink-0 rounded-full bg-[#1d6a49] px-2 py-0.5 text-[11px] font-semibold text-white shadow-xs', className)}>
      ✓ {m.ui_plan_key_choice({}, { locale: lang })}
    </span>
  )
}

const nodeCardVariants = cva(
  'node absolute flex w-[224px] cursor-pointer flex-col justify-center gap-[5px] overflow-visible rounded-[10px] border px-3 py-[9px] text-left leading-[1.38] shadow-[var(--shadow-card)] z-[1] transition-[transform,box-shadow,border-color,opacity] duration-150 ease-out hover:-translate-y-px hover:shadow-[var(--shadow-card-hover)] hover:z-[2]',
  {
    variants: {
      kind: {
        option: 'border-[#d4e0ea] [--strip:#4a9a70] bg-white',
        selection: 'border-[#b5d4ea] [--strip:#256aa8] bg-[#f4f9fe]',
        condition: 'border-[1.5px] border-dashed border-[#ddb054] bg-[#fffcf2]',
        condition_branch:
          'rounded-[11px] border-[#e4d5b0] bg-[#fcfaf2] text-[#4d4026] shadow-[0_1px_3px_rgba(77,64,38,0.06)]',
        date: 'rounded-[14px] border-[#1c3d5c] bg-[linear-gradient(135deg,#28547d_0%,#1d3e5e_100%)] px-3.5 py-[9px] text-[#fcfdff] shadow-[0_3px_10px_rgba(29,62,94,0.22)]',
        quit: 'rounded-[11px] border-[#561f2e] [--strip:#eab062] bg-[linear-gradient(135deg,#7c3548_0%,#602535_100%)] text-[#fffafb] shadow-[0_3px_10px_rgba(96,37,53,0.22)]',
        block: 'border-[#cabde2] [--strip:#7b5ea8] bg-[#f8f5fd]',
        jump: 'border-[#cabde2] [--strip:#7b5ea8] bg-[#f8f5fd]',
      },
      dateExit: {
        true: 'hover:bg-[linear-gradient(135deg,#2e6190_0%,#224a70_100%)]',
        false: '',
      },
      visited: {
        true: 'border-[#66aa84] shadow-[inset_0_0_0_1px_rgba(43,122,82,0.14),var(--shadow-card)]',
        false: '',
      },
      muted: {
        true: 'opacity-[0.36]',
        strong: 'opacity-[0.30]',
        false: '',
      },
    },
    compoundVariants: [
      { kind: 'option', visited: true, class: 'bg-[#f3fbf6]' },
      { kind: 'selection', visited: true, class: 'bg-[#eff8f7]' },
      { kind: 'condition', visited: true, class: 'border-[#77ad88] bg-[#fafbf0]' },
      { kind: 'condition_branch', visited: true, class: 'border-[#77ad88] bg-[#f7faf0]' },
    ],
    defaultVariants: {
      kind: 'option',
      dateExit: false,
      visited: false,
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
  selection: 'text-[#256aa8]',
  condition: 'text-[#c07f18]',
  condition_branch: 'text-[#b88930]',
  date: 'text-[#f3ca6b] mt-0',
  quit: 'text-[#f2be72]',
}

function NodeKindIcon({ kind, positiveEnding }: { kind: string; positiveEnding?: boolean }) {
  const props = {
    className: cn('mt-[3px] shrink-0 opacity-90', KIND_ICON_COLOR[kind]),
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
          className="mt-[2px] shrink-0 text-[#f5cd64]"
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
  focusSeq,
  planner,
  filterMatch = false,
  muted = false,
  badges = [],
  replay,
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
  const isDarkSurface = kind === 'date' || kind === 'quit'
  const isPositiveEnding =
    kind === 'quit' &&
    !/\bbad\b|バッド/i.test(title) &&
    /\b(good|true|ending)\b|グッドエンド|トゥルーエンド|エンド$|隠しエンド|隐藏结局/i.test(title)
  const effectiveKind = conditionBranch ? 'condition_branch' : kind
  const cardKind: NodeCardKind = KNOWN_KINDS.has(effectiveKind)
    ? (effectiveKind as NodeCardKind)
    : 'option'

  return (
    <div
      data-card-kind={cardKind}
      data-node={data?.node}
      data-planner-node={planner}
      data-filter-match={filterMatch ? 'true' : undefined}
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
          muted: focused ? false : muted,
        }),
        isPositiveEnding &&
          'border-[#1b5245] [--strip:#f2c85b] bg-[linear-gradient(135deg,#256b5b_0%,#1b5245_100%)] text-[#fffef8] shadow-[0_3px_12px_rgba(27,82,69,0.24)]',
        kind,
        dateExit && 'date-exit',
        focused && 'focused !opacity-100',
        filterMatch && !focused && 'ring-2 ring-[#256aa8]/45',
        planner === 'critical' && 'border-[#1f6b4b] bg-[#eefaf3] ring-2 ring-[#257a55]/40',
        planner === 'path' && 'outline-2 outline-[#31745b] outline-offset-1',
        planner === 'trap' && trapOutline,
        visited && 'visited',
        met && 'met',
        Boolean(muted) && !focused && 'muted',
      )}
      style={style}
    >
      {focused && <span key={focusSeq} className="arrival" aria-hidden="true" />}
      <button
        type="button"
        className="node-main flex w-full cursor-pointer flex-col justify-center gap-[5px] border-0 bg-transparent p-0 text-left text-inherit hover:bg-transparent"
        onClick={onPrimary}
      >
        <span
          className={cn('flex w-full gap-1.5', kind === 'date' ? 'items-center' : 'items-start')}
        >
          {replay ? <RotateCcw size={13} className="mt-1 shrink-0 text-violet-700" aria-hidden="true" />
            : <NodeKindIcon kind={effectiveKind} positiveEnding={isPositiveEnding} />}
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
              className="ml-auto inline-flex shrink-0 items-center self-center text-[#f3ca6b]"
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
                      ? 'border-[#f2cc7b]/55 bg-[#f2cc7b]/22 text-[#fff7e2]'
                      : 'border-[#dfb155] bg-[#fdf0cc] text-[#8a580e]',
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
                    isDarkSurface ? 'text-[#b7e8cb]' : 'text-[#2b7a52]',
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
        {planner === 'critical' && <KeyChoiceBadge lang={lang} className="absolute -top-2.5 right-2" />}
        {planner === 'trap' && <span className="sr-only">{m.ui_plan_trap({}, { locale: lang })}</span>}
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
            {events.slice(0, 2).map((mark) => {
              const label = coreValue(lang, 'event.' + mark + '.label', mark)
              return (
                <span
                  key={mark}
                  className={cn(
                    'node-event inline-flex items-center gap-1 rounded-md border px-[7px] py-px text-[11px] font-medium leading-[1.35]',
                    isDarkSurface
                      ? 'border-[#f2cc7b]/40 bg-[#f2cc7b]/18 text-[#fff6e0]'
                      : 'border-[#e7d4a2] bg-[#fff9e8] text-[#634712]',
                  )}
                  title={label}
                >
                  <EventIcon mark={mark} active size={13} className="shrink-0" />
                  <span>{label.split(' / ')[0]}</span>
                </span>
              )
            })}
            {events.length > 2 && (
              <span className="event-count rounded-md border border-[#e7d4a2] bg-[#fff9e8] px-1.5 py-px text-[11px] font-medium leading-[1.35] text-[#634712]">
                {m.ui_event_count({ count: events.length - 2 }, { locale: lang })}
              </span>
            )}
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
                  ? 'border-[#fff8e0]/32 bg-white/15 text-[#fffaf0] hover:bg-white/25'
                  : 'border-[#c2ddf4] bg-[#eaf4fc] text-[#1f5c96] hover:bg-[#dcecfb]',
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
              className="node-source inline-flex items-center gap-1 rounded-full border border-[#e5cd90] bg-[#fdf4db] px-2 py-0.5 text-[11px] font-medium leading-[1.35] text-[#7a5110] transition-colors hover:bg-[#f9e8bc]"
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
                    ? 'border-[#fff0d6]/34 bg-white/15 text-[#fff6e8] hover:bg-white/25'
                    : 'border-violet-200 bg-violet-50 text-violet-900 hover:bg-violet-100',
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
