import type { ChapterContent, ChapterGroup, ChapterPart } from './chapter-types'
import { chapterCredit } from './chapter-markdown'
import { m } from './i18n'
import { siteOrigin } from './public-pages'

function Parts({ parts }: { parts: ChapterPart[] }) {
  return parts.map(({ href, text }, index) =>
    href ? <a key={index} className="underline" href={href.slice(siteOrigin.length)}>{text}</a> : text,
  )
}

function Group({ group }: { group: ChapterGroup }) {
  const List = group.ordered ? 'ol' : 'ul'
  return (
    <div className="my-2">
      {group.label && <p className="font-medium">{group.label}</p>}
      {group.note && <p>{group.note}</p>}
      <List className={group.ordered ? 'list-decimal pl-6' : 'list-disc pl-6'}>
        {group.items.map(({ parts, groups }, index) => (
          <li key={index}>
            <Parts parts={parts} />
            {groups?.map((child, childIndex) => <Group key={childIndex} group={child} />)}
          </li>
        ))}
      </List>
    </div>
  )
}

export function ChapterReading({ chapter }: { chapter: ChapterContent }) {
  const { lang, title, route, nodes, markdown } = chapter
  return (
    <details className="chapter-reading mx-auto w-full max-w-3xl px-5 py-4 break-words">
      <summary className="cursor-pointer font-semibold">{m.ui_chapter_reading({}, { locale: lang })}</summary>
      <section aria-label={title} className="mt-4">
        <p>{route} · {title}</p>
        <p className="text-sm">
          {chapterCredit} · <a href={markdown} className="underline">{m.ui_chapter_markdown({}, { locale: lang })}</a>
        </p>
        <ol className="list-none">
          {nodes.map(node => (
            <li key={node.id} id={node.id} className="border-t border-[var(--border-soft)] py-3">
              <p className="text-sm">{node.kind}</p>
              <h2 className="font-semibold"><a href={'#' + node.id}>{node.title}</a></h2>
              {node.notes.map((parts, index) => <p key={index} className="my-2"><Parts parts={parts} /></p>)}
              {node.groups.map((group, index) => <Group key={index} group={group} />)}
            </li>
          ))}
        </ol>
      </section>
    </details>
  )
}
