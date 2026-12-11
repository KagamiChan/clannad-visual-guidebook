import { createFileRoute } from '@tanstack/react-router'
import { loadChapter } from '../../../chapter-content'
import { renderChapterMarkdown } from '../../../chapter-markdown'
import { languageFromPrefix } from '../../../language'

export const Route = createFileRoute('/$lang/guide-markdown/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const lang = languageFromPrefix(params.lang)
        const chapter = lang && await loadChapter(params._splat ?? '', lang)
        if (!chapter) return new Response('Chapter not found', { status: 404 })
        return new Response(renderChapterMarkdown(chapter.content), {
          headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
        })
      },
    },
  },
})
