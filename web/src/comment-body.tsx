import { Link } from '@tanstack/react-router'
import { EventIcon } from './icons'
import { coreValue, m, type Lang } from './i18n'
import { manifest, routeEntry, sectionRoute } from './manifest'
import type { CommentTokenRef, GraphNode } from './types'

type Comment = NonNullable<GraphNode['comment']>
const marks = manifest.assets?.eventMarks ?? []

function EventFlags({ flags, note, lang }: { flags: boolean[]; note: string; lang: Lang }) {
  return (
    <div
      className="eventflags"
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
            className={flags[i] ? 'active' : ''}
            role="img"
            aria-label={label + ' — ' + state}
          >
            <EventIcon mark={mark} active={flags[i]} size={20} />
            <span aria-hidden="true">{label}</span>
          </span>
        )
      })}
      {note && <p>{note}</p>}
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

export function CommentBody({ comment, lang }: { comment: Comment; lang: Lang }) {
  return (
    <>
      {comment.summary && (
        <p>
          <span>{comment.summary}</span>
        </p>
      )}
      {comment.selectTokens.length > 0 && (
        <section>
          <h3>{m.ui_choice_hint({}, { locale: lang })}</h3>
          <p>
            {comment.selectTokens.map((token, i) => {
              const target = token.ref ? commentRefTarget(token.ref) : null
              const className = [token.color, target ? 'token-ref' : ''].filter(Boolean).join(' ')
              return target ? (
                <Link
                  key={i}
                  to="/guide/$route/$page"
                  params={sectionRoute(target.sectionId)}
                  search={target.node ? { node: target.node } : {}}
                  className={className}
                >
                  {token.text}
                </Link>
              ) : (
                <span key={i} className={token.color}>
                  {token.text}
                </span>
              )
            })}
          </p>
        </section>
      )}
      {comment.caution && (
        <section>
          <h3>{m.ui_caution({}, { locale: lang })}</h3>
          <p>
            <span>{comment.caution}</span>
          </p>
        </section>
      )}
      {comment.optionGroups.map((g, i) => (
        <section key={i}>
          <h3>{m.ui_choice_path({}, { locale: lang })}</h3>
          <p className="choices">
            {g.choices.map((choice, j) => (
              <span
                key={j}
                className={'choice ' + (choice.style === '+' ? 'a' : choice.style === '-' ? 'b' : '')}
                title={
                  choice.style === '+'
                    ? m.ui_arrow_right({}, { locale: lang })
                    : choice.style === '-'
                      ? m.ui_arrow_down({}, { locale: lang })
                      : ''
                }
              >
                <b aria-hidden="true">{choice.style === '+' ? '→' : choice.style === '-' ? '↓' : '·'}</b>
                {choice.text}
              </span>
            ))}
          </p>
          {g.events.length > 0 && <EventFlags flags={g.events} note={g.eventNote} lang={lang} />}
        </section>
      ))}
      {!comment.optionGroups.length && (comment.events.some(Boolean) || comment.eventNote) && (
        <EventFlags flags={comment.events} note={comment.eventNote} lang={lang} />
      )}
    </>
  )
}
