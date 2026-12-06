import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'
import { manifest, routeEntry, sectionRoute } from './manifest'
import type { CommentTokenRef, GraphNode } from './types'

type Comment = NonNullable<GraphNode['comment']>
const marks = manifest.assets?.eventMarks ?? []

function EventFlags({ flags, note, lang }: { flags: boolean[]; note: string; lang: Lang }) {
  return (
    <div
      className="eventflags grid grid-cols-2 gap-1.5"
      role="group"
      aria-label={m.ui_event_flags_label({}, { locale: lang })}
    >
      {marks.map((mark, i) => {
        const label = coreValue(lang, 'event.' + mark + '.label', mark)
        const state = flags[i]
          ? m.ui_event_active({}, { locale: lang })
          : m.ui_event_inactive({}, { locale: lang })
        return (
          <span
            key={mark}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs leading-snug transition-colors',
              flags[i]
                ? 'active border-[#9fb89f] bg-[#edf3e7] font-semibold text-foreground'
                : 'border-[#e4e8dc] bg-[#f7f8f1] text-[#7a897c]',
            )}
            role="img"
            aria-label={label + ' — ' + state}
          >
            <EventIcon mark={mark} active={flags[i]} size={20} className="shrink-0" />
            <span aria-hidden="true">{label}</span>
          </span>
        )
      })}
      {note && <p className="col-span-full mt-1 mb-0 text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

function commentRefTarget(ref: CommentTokenRef): { sectionId: string; node: string } | null {
  if (ref.kind === 'node') {
    return ref.sectionId && ref.nodeId ? { sectionId: ref.sectionId, node: ref.nodeId } : null
  }
  const sectionId = routeEntry(ref.routeId)
  return sectionId ? { sectionId, node: '' } : null
}

const sectionClass = 'mt-[18px] border-t border-[#d9dfd0] pt-3.5'
const headingClass = 'm-0 mb-2 text-[0.84rem] font-semibold tracking-[0.02em] text-[#486447]'
const bodyParaClass = 'm-0 mb-2.5 whitespace-pre-line text-[0.9rem] last:mb-0'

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
          <h3 className={headingClass}>{m.ui_choice_path({}, { locale: lang })}</h3>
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
      {comment.selectTokens.length > 0 && (
        <section className="mt-3.5 rounded-lg border border-[#cde0ee] bg-[#f3f8fc] px-3 py-2.5">
          <h3 className="m-0 mb-1 text-[0.78rem] font-semibold tracking-[0.03em] text-[#285378]">
            {m.ui_choice_hint({}, { locale: lang })}
          </h3>
          <p className="m-0 whitespace-pre-line text-[0.88rem] leading-[1.6]">
            {comment.selectTokens.map((token, i) => {
              const target = token.ref ? commentRefTarget(token.ref) : null
              const toneClass =
                token.color === 'blue'
                  ? 'blue text-[#2c5b94]'
                  : token.color === 'red'
                    ? 'red text-[#a02c35]'
                    : ''
              return target ? (
                <Link
                  key={i}
                  to="/guide/$route/$page"
                  params={sectionRoute(target.sectionId)}
                  search={target.node ? { node: target.node } : {}}
                  className={cn(
                    toneClass,
                    'token-ref font-medium underline decoration-current/45 underline-offset-2 transition-colors hover:decoration-current',
                  )}
                >
                  {token.text}
                </Link>
              ) : (
                <span key={i} className={toneClass || undefined}>
                  {token.text}
                </span>
              )
            })}
          </p>
        </section>
      )}
      {comment.caution && (
        <section className="mt-3.5 rounded-lg border border-[#e5d2a3] bg-[#fdf8ea] px-3 py-2.5">
          <h3 className="m-0 mb-1 text-[0.78rem] font-semibold tracking-[0.03em] text-[#7a581c]">
            {m.ui_caution({}, { locale: lang })}
          </h3>
          <p className="m-0 whitespace-pre-line text-[0.88rem] leading-[1.6] text-[#4f4226]">
            <span>{comment.caution}</span>
          </p>
        </section>
      )}
      {optionGroups.map((g, i) => (
        <section className={sectionClass} key={i}>
          <h3 className={headingClass}>{m.ui_choice_path({}, { locale: lang })}</h3>
          <p className="choices my-1.5 flex flex-wrap gap-1.5">
            {g.choices.map((choice, j) => (
              <span
                key={j}
                className={cn(
                  'choice inline-flex items-center gap-1 rounded-[5px] border bg-[#fbfbf2] px-2 py-0.5 text-[0.84rem]',
                  choice.style === '+'
                    ? 'a border-[#a9c0a4]'
                    : choice.style === '-'
                      ? 'b border-[#cbb9a4]'
                      : 'border-[#d3dbc8]',
                )}
                title={
                  choice.style === '+'
                    ? m.ui_arrow_right({}, { locale: lang })
                    : choice.style === '-'
                      ? m.ui_arrow_down({}, { locale: lang })
                      : ''
                }
              >
                <b className="text-[#4c6a50]" aria-hidden="true">
                  {choice.style === '+' ? '→' : choice.style === '-' ? '↓' : '·'}
                </b>
                {choice.text}
              </span>
            ))}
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
