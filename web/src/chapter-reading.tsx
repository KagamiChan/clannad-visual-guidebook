import type { ChapterContent, ChapterGroup, ChapterPart } from './chapter-types'
import { BookText } from 'lucide-react'
import { m } from './i18n'
import { siteOrigin } from './public-pages'

type PartLabel = (part: ChapterPart) => string

function Parts({ parts, label }: { parts: ChapterPart[]; label: PartLabel }) {
  return parts.map((part, index) =>
    part.href ? <a key={index} className="underline" href={part.href.slice(siteOrigin.length)}>{label(part)}</a> : label(part),
  )
}

function Group({ group, label }: { group: ChapterGroup; label: PartLabel }) {
  const List = group.ordered ? 'ol' : 'ul'
  return (
    <div className="my-2">
      {group.label && <p className="font-medium">{group.label}</p>}
      {group.note && <p>{group.note}</p>}
      <List className={group.ordered ? 'list-decimal pl-6' : 'list-disc pl-6'}>
        {group.items.map(({ parts, groups }, index) => (
          <li key={index}>
            <Parts parts={parts} label={label} />
            {groups?.map((child, childIndex) => <Group key={childIndex} group={child} label={label} />)}
          </li>
        ))}
      </List>
    </div>
  )
}

export function ChapterReading({ chapter, spoilerShield, detailsRef, maskTitle, badgeLabel, onToggle, onJump }: {
  chapter: ChapterContent
  spoilerShield: boolean
  detailsRef: React.Ref<HTMLDetailsElement>
  badgeLabel: (key: string, text: string) => string
  maskTitle: (nodeId: string, title: string) => string
  onToggle: (open: boolean) => void
  onJump: (section: string, nodeId: string) => void
}) {
  const label: PartLabel = ({ nodeId, badgeKey, text }) => {
    if (nodeId) return maskTitle(nodeId, text)
    return badgeKey ? badgeLabel(badgeKey, text) : text
  }
  const { lang, title, route, nodes, markdown } = chapter
  return (
    <details className="chapter-reading group" ref={detailsRef} onToggle={event => onToggle(event.currentTarget.open)}
      onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        const link = (event.target as Element).closest('a')
        if (!link?.hash || link.origin !== location.origin) return
        const sectionId = link.pathname.split('/guide/')[1]
        if (!sectionId) return
        event.preventDefault()
        onJump(sectionId, link.hash.slice(1))
      }}
    >
      <summary title={m.ui_chapter_reading({}, { locale: lang })}
        className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-lg border border-[var(--border-soft)] bg-white px-2 text-xs font-medium group-open:bg-sky-100">
        <BookText size={16} aria-hidden="true" />
        <span className="max-[1150px]:sr-only">{m.ui_chapter_reading({}, { locale: lang })}</span>
      </summary>
      <section aria-label={title} className="absolute inset-x-0 top-full z-[5] overflow-auto bg-white px-5 py-4 leading-relaxed text-[var(--ink-secondary)] [overflow-wrap:anywhere]">
        <p className="text-lg font-semibold">{route === title ? title : route + ' · ' + title}</p>
        <p className="text-sm">
          {m.ui_chapter_credit({}, { locale: lang })} · <a href={markdown} className="underline">{m.ui_chapter_markdown({}, { locale: lang })}
            {spoilerShield && <small> {m.ui_markdown_spoilers({}, { locale: lang })}</small>}
          </a>
        </p>
        <ol className="mt-4 list-none">
          {nodes.map(node => (
            <li key={node.id} id={node.id} className="border-t border-[var(--border-soft)] py-3">
              <p className="text-xs text-muted-foreground">{node.kind}</p>
              <h2 className="font-semibold text-[var(--accent-sky-deep)]">
                <a href={'#' + node.id}>{maskTitle(node.id, node.title)}</a>
              </h2>
              {node.notes.map((parts, index) => <p key={index} className="my-2"><Parts parts={parts} label={label} /></p>)}
              {node.groups.map((group, index) => <Group key={index} group={group} label={label} />)}
            </li>
          ))}
        </ol>
      </section>
    </details>
  )
}
