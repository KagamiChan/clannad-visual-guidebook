import { getRouteApi, lazyRouteComponent } from '@tanstack/react-router'
import { m, type Lang } from '../i18n'
import { ContentProse } from './components'

const pages = {
  home: {
    'zh-CN': lazyRouteComponent(() => import('./home.zh-CN.mdx')),
    en: lazyRouteComponent(() => import('./home.en.mdx')),
    ja: lazyRouteComponent(() => import('./home.ja.mdx')),
  },
  timeline: {
    'zh-CN': lazyRouteComponent(() => import('./timeline.zh-CN.mdx')),
    en: lazyRouteComponent(() => import('./timeline.en.mdx')),
    ja: lazyRouteComponent(() => import('./timeline.ja.mdx')),
  },
  buy: {
    'zh-CN': lazyRouteComponent(() => import('./buy.zh-CN.mdx')),
    en: lazyRouteComponent(() => import('./buy.en.mdx')),
    ja: lazyRouteComponent(() => import('./buy.ja.mdx')),
  },
  about: {
    'zh-CN': lazyRouteComponent(() => import('./about.zh-CN.mdx')),
    en: lazyRouteComponent(() => import('./about.en.mdx')),
    ja: lazyRouteComponent(() => import('./about.ja.mdx')),
  },
}

const titles = {
  home: () => 'CLANNAD',
  timeline: (lang: Lang) => m.ui_site_timeline({}, { locale: lang }) + ' · CLANNAD',
  buy: (lang: Lang) => m.ui_site_buy({}, { locale: lang }) + ' · CLANNAD',
  about: (lang: Lang) => m.ui_about_title({}, { locale: lang }) + ' · CLANNAD',
}

export function contentRoute(page: keyof typeof pages) {
  return {
    loader: async ({ context }: { context: { lang: Lang } }) => {
      // Preload the active MDX module before SSR renders the article.
      await pages[page][context.lang].preload?.()
    },
    head: ({ match }: { match: { context: { lang: Lang } } }) => ({
      meta: [{ title: titles[page](match.context.lang) }],
    }),
    component: function ContentPage() {
      const { lang } = getRouteApi('/$lang').useRouteContext()
      return (
        <ContentProse
          Content={pages[page][lang]}
          lang={lang}
          variant={page === 'home' ? 'home' : 'folio'}
        />
      )
    },
  }
}
