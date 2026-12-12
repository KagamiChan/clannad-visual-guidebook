import type { ChapterContent, ChapterGroup, ChapterPart } from './chapter-types'

export const chapterCredit = '2008 KamiKey/KeyFC guide · Lean 4 verification for Steam build 6751983'

function markdownText(text: string) {
  return text.replace(/\r?\n/g, '  \n').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]~|#!]/g, '\\$&')
}

export function markdownLink(label: string, href: string) {
  return '[' + markdownText(label) + '](' + href + ')'
}

function renderParts(parts: ChapterPart[]) {
  return parts.map(({ text, href, emphasis }) => href ? markdownLink(text, href) : emphasis ? '**' + markdownText(text) + '**' : markdownText(text)).join('')
}

function renderGroup(group: ChapterGroup, indent = ''): string[] {
  const prefix = group.label ? [indent + '**' + markdownText(group.label) + '**', ''] : []
  if (group.note) prefix.push(indent + markdownText(group.note), '')
  const items = group.items.flatMap(({ parts, groups }, index) => [
    indent + (group.ordered ? (index + 1) + '. ' : '- ') + renderParts(parts).replaceAll('\n', '\n' + indent + (group.ordered ? '   ' : '  ')),
    ...(groups ?? []).flatMap(child => renderGroup(child, indent + (group.ordered ? '   ' : '  '))),
  ])
  return [...prefix, ...items]
}

export function renderChapterMarkdown(chapter: ChapterContent) {
  return [
    '# ' + markdownText(chapter.title),
    '',
    '> ' + chapterCredit,
    '',
    '- Locale: `' + chapter.lang + '`',
    '- sectionId: `' + chapter.sectionId + '`',
    '- Route: ' + markdownText(chapter.route),
    '- Canonical source: ' + markdownLink(chapter.title, chapter.source),
    '',
    ...chapter.nodes.flatMap(node => [
      '## ' + markdownText(node.title),
      '',
      '`' + node.id + '` · ' + markdownText(node.kind) + ' · ' + markdownLink('HTML', chapter.source + '#' + node.id),
      '',
      ...node.notes.flatMap(parts => [renderParts(parts), '']),
      ...node.groups.flatMap(group => [...renderGroup(group), '']),
    ]),
  ].join('\n')
}
