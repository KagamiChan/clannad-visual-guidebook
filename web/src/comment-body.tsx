import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'
import { manifest, routeEntry, sectionLink } from './manifest'
import type { GraphNode } from './types'

type Comment = NonNullable<GraphNode['comment']>
const marks = manifest.assets?.eventMarks ?? []

function EventFlags({ flags, note, lang }: { flags: boolean[]; note: string; lang: Lang }) {
  const activeMarks = marks.filter((_, i) => Boolean(flags[i]))
  if (!activeMarks.length && !note) return null
  return (
    <div
      className="eventflags flex flex-col gap-2"
      role="group"
      aria-label={m.ui_event_flags_label({}, { locale: lang })}
    >
      {activeMarks.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {activeMarks.map((mark) => {
            const label = coreValue(lang, 'event.' + mark + '.label', mark)
            return (
              <span
                key={mark}
                className="active inline-flex items-center gap-1.5 rounded-full border border-[#e7d4a2] bg-[#fff9e8] px-2.5 py-1 text-xs font-medium leading-snug text-[#634712]"
                role="img"
                aria-label={label}
              >
                <EventIcon mark={mark} active size={16} className="shrink-0" />
                <span aria-hidden="true">{label}</span>
              </span>
            )
          })}
        </div>
      )}
      {note && <p className="m-0 text-[0.84rem] leading-[1.6] text-muted-foreground">{note}</p>}
    </div>
  )
}

function segmentTarget(
  ref: { kind: 'node'; sectionId: string; nodeId: string } | { kind: 'route'; routeId: string },
): { sectionId: string; node: string } | null {
  if (ref.kind === 'node')
    return ref.sectionId && ref.nodeId ? { sectionId: ref.sectionId, node: ref.nodeId } : null
  const sectionId = routeEntry(ref.routeId)
  return sectionId ? { sectionId, node: '' } : null
}

const sectionClass = 'mt-[18px] border-t border-[var(--border-soft)] pt-3.5'
const headingClass =
  'm-0 mb-2 text-[0.82rem] font-semibold tracking-[0.02em] text-[var(--ink-muted)]'
const bodyParaClass = 'm-0 mb-2.5 whitespace-pre-line text-[0.9rem] text-[var(--ink-secondary)] last:mb-0'

export function OptionEventSection({
  groups,
  lang,
}: {
  groups: Comment['optionGroups']
  lang: Lang
}) {
  if (!groups.length) return null
  return (
    <>
      {groups.map((g, i) => (
        <section className={sectionClass} key={i}>
          <h3 className={headingClass}>{m.ui_affected_events({}, { locale: lang })}</h3>
          {g.events.some(Boolean) ? (
            <EventFlags flags={g.events} note={g.eventNote} lang={lang} />
          ) : (
            g.eventNote && (
              <p className="mt-1 mb-0 text-[0.86rem] leading-[1.6] text-muted-foreground">
                <span>{g.eventNote}</span>
              </p>
            )
          )}
        </section>
      ))}
    </>
  )
}

function CommentSegments({ segments, lang }: { segments: Comment['selectSegments']; lang: Lang }) {
  return segments.map((segment, i) => {
    const toneClass =
      segment.kind !== 'text' && segment.color === 'blue'
        ? 'blue text-[#1f5c96]'
        : segment.kind !== 'text' && segment.color === 'red'
          ? 'red text-[#a53352]'
          : ''
    if (segment.kind === 'text') return <span key={i}>{segment.text}</span>
    const target = segment.kind === 'ref' ? segmentTarget(segment.ref) : null
    return target ? (
      <Link
        key={i}
        resetScroll={false}
        {...sectionLink(target.sectionId, lang)}
        search={target.node ? { node: target.node } : {}}
        className={cn(
          toneClass,
          'token-ref rounded bg-white/80 px-1 font-medium after:ml-0.5 after:text-xs after:content-["↗"] underline decoration-current/45 underline-offset-2 transition-colors hover:decoration-current',
        )}
      >
        {segment.text}
      </Link>
    ) : (
      <span key={i} className={segment.color === 'blue' ? 'font-semibold text-[var(--ink-primary)]' : toneClass}>
        {segment.text}
      </span>
    )
  })
}

export function CommentBody({
  comment,
  lang,
  optionGroups = comment.optionGroups,
}: {
  comment: Comment
  lang: Lang
  optionGroups?: Comment['optionGroups']
}) {
  return (
    <>
      {comment.summary && (
        <p className={bodyParaClass}>
          <span>{comment.summary}</span>
        </p>
      )}
      {!!comment.rules?.length && (
        <ol className="mt-3 grid list-none gap-2 p-0 text-sm leading-relaxed">
          {comment.rules.map((rule, index) => (
            <li key={index} className={cn(
              'rounded-lg border-l-4 px-3 py-2',
              {
                require: 'border-sky-400 bg-sky-50',
                exclude: 'border-rose-400 bg-rose-50',
                case: 'border-slate-300 bg-slate-50',
                checklist: 'border-indigo-300 bg-indigo-50',
                outcome: 'border-emerald-400 bg-emerald-50',
              }[rule.kind],
            )}>
              {rule.date && (
                <b className="mr-2 inline-block rounded-full bg-white px-2 text-xs tabular-nums text-slate-700">
                  {rule.date}
                </b>
              )}
              <CommentSegments segments={rule.segments} lang={lang} />
            </li>
          ))}
        </ol>
      )}
      {comment.selectSegments.length > 0 && (
        <section className="mt-3.5 rounded-xl border border-[#c7dff4] bg-[#f2f8fe] px-3.5 py-2.5">
          <h3 className="m-0 mb-1 text-[0.78rem] font-semibold tracking-[0.03em] text-[#1f5c96]">
            {m.ui_choice_hint({}, { locale: lang })}
          </h3>
          <p className="m-0 whitespace-pre-line text-[0.88rem] leading-[1.6] text-[var(--ink-primary)]">
            <CommentSegments segments={comment.selectSegments} lang={lang} />
          </p>
        </section>
      )}
      {comment.caution && (
        <section className="mt-3.5 rounded-xl border border-[#ead49a] bg-[#fffbf0] px-3.5 py-2.5">
          <h3 className="m-0 mb-1 text-[0.78rem] font-semibold tracking-[0.03em] text-[#7c5312]">
            {m.ui_caution({}, { locale: lang })}
          </h3>
          <p className="m-0 whitespace-pre-line text-[0.88rem] leading-[1.6] text-[#4e3f22]">
            {comment.cautionSegments ? (
              <CommentSegments segments={comment.cautionSegments} lang={lang} />
            ) : (
              <span>{comment.caution}</span>
            )}
          </p>
        </section>
      )}
      {optionGroups.map((g, i) => (
        <section className={sectionClass} key={i}>
          <h3 className={headingClass}>{m.ui_choice_path({}, { locale: lang })}</h3>
          <p className="choices my-1.5 flex flex-wrap gap-1.5">
            {g.choices.map((choice, j) => {
              // A linked path chip navigates to the canonical option card.
              // Unlinked chips are the manual legend's plain sample text.
              const target = choice.ref
                ? { sectionId: choice.ref.sectionId, node: choice.ref.nodeId }
                : null
              const className = cn(
                'choice inline-flex items-center gap-1 rounded-md border bg-[#f8fbfe] px-2 py-0.5 text-[0.84rem] text-[var(--ink-primary)]',
                choice.style === '+'
                  ? 'a border-[#b6dbc4]'
                  : choice.style === '-'
                    ? 'b border-[#dfc9a4]'
                    : 'border-[var(--border-soft)]',
                target &&
                  'token-ref rounded bg-white/80 px-1 font-medium after:ml-0.5 after:text-xs after:content-["↗"] underline decoration-current/45 underline-offset-2 transition-colors hover:bg-[var(--accent-sky-soft)] hover:decoration-current',
              )
              const title =
                choice.style === '+'
                  ? m.ui_arrow_right({}, { locale: lang })
                  : choice.style === '-'
                    ? m.ui_arrow_down({}, { locale: lang })
                    : ''
              const body = (
                <>
                  <b className="text-[var(--accent-sky)]" aria-hidden="true">
                    {choice.style === '+' ? '→' : choice.style === '-' ? '↓' : '·'}
                  </b>
                  {choice.text}
                </>
              )
              return target ? (
                <Link
                  key={j}
                  resetScroll={false}
                  {...sectionLink(target.sectionId, lang)}
                  search={target.node ? { node: target.node } : {}}
                  className={className}
                  title={title || undefined}
                >
                  {body}
                </Link>
              ) : (
                <span key={j} className={className} title={title}>
                  {body}
                </span>
              )
            })}
          </p>
          {g.events.some(Boolean) ? (
            <EventFlags flags={g.events} note={g.eventNote} lang={lang} />
          ) : (
            g.eventNote && (
              <p className="mt-1.5 mb-0 text-xs text-muted-foreground">
                <span>{g.eventNote}</span>
              </p>
            )
          )}
        </section>
      ))}
      {!comment.optionGroups.length && (comment.events.some(Boolean) || comment.eventNote) && (
        <EventFlags flags={comment.events} note={comment.eventNote} lang={lang} />
      )}
    </>
  )
}
