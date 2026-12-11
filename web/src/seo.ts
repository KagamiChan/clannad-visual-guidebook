import { m, routeLabel, type Lang } from './i18n'
import { canonicalUrl, chapterPath, editorialPages, languageAlternates, markdownPath, type EditorialPage } from './public-pages'
import type { Section } from './types'

const editorial = {
  'zh-CN': {
    home: ['CLANNAD 游戏与攻略', '了解 Key 的视觉小说《CLANNAD》，浏览发行时间线、正版购买指南和多语言流程攻略。'],
    timeline: ['CLANNAD 发行时间线', '按日期查阅《CLANNAD》游戏各版本的发行记录及动画改编。'],
    buy: ['购买 CLANNAD', '比较《CLANNAD》的正版游戏版本、支持语言和官方购买渠道。'],
    about: ['关于本站与制作人员', '查阅《CLANNAD》制作人员、2008 年攻略的原始署名和 Steam 版验证说明。'],
  },
  en: {
    home: ['CLANNAD game and walkthrough', 'Explore Key’s visual novel CLANNAD, its release history, official editions and multilingual walkthrough.'],
    timeline: ['CLANNAD release timeline', 'Browse the dated releases of CLANNAD game editions and anime adaptations.'],
    buy: ['Where to buy CLANNAD', 'Compare official editions of CLANNAD, supported languages and storefronts.'],
    about: ['About the guide and credits', 'Find the CLANNAD staff credits, attribution for the 2008 guide and details of the Steam verification.'],
  },
  ja: {
    home: ['CLANNAD ゲーム紹介・攻略', 'Key のビジュアルノベル『CLANNAD』の作品紹介、発売年表、購入案内、多言語攻略ガイド。'],
    timeline: ['CLANNAD 発売年表', '『CLANNAD』の各ゲーム版の発売日とアニメ化の記録を時系列で紹介します。'],
    buy: ['CLANNAD の購入', '『CLANNAD』の正規版、対応言語、公式ストアを比較できます。'],
    about: ['サイトについて・制作スタッフ', '『CLANNAD』の制作スタッフ、2008 年版攻略の出典、Steam 版の検証について。'],
  },
} satisfies Record<Lang, Record<EditorialPage, [string, string]>>

function metadata(lang: Lang, path: string, title: string, description: string) {
  return {
    meta: [{ title }, { name: 'description', content: description }],
    links: [
      { rel: 'canonical', href: canonicalUrl(lang, path) },
      ...languageAlternates(path).map(({ hreflang, href }) => ({ rel: 'alternate', hrefLang: hreflang, href })),
    ],
  }
}

export function editorialHead(page: EditorialPage) {
  return ({ match }: { match: { context: { lang: Lang } } }) => {
    const { lang } = match.context
    const [title, description] = editorial[lang][page]
    return metadata(lang, editorialPages[page], page === 'home' ? title : title + ' · CLANNAD', description)
  }
}

export function chapterHead({ loaderData }: { loaderData?: { lang: Lang; section: Section } }) {
  if (!loaderData) return {}
  const { lang, section } = loaderData
  const route = routeLabel(lang, section.route)
  const context = route === section.title ? route : route + ' · ' + section.title
  const descriptions = {
    'zh-CN': 'CLANNAD ' + context + '攻略。查看游戏选项、分支条件、结局及相连章节。',
    en: 'CLANNAD walkthrough for ' + context + ', with exact game choices, branch conditions, outcomes and links to related chapters.',
    ja: 'CLANNAD『' + context + '』の攻略。ゲーム内の選択肢、分岐条件、エンディング、関連章を確認できます。',
  }
  const head = metadata(lang, chapterPath(section.sectionId), context + ' · CLANNAD', descriptions[lang])
  return {
    ...head,
    links: [
      ...head.links,
      {
        rel: 'alternate',
        type: 'text/markdown',
        title: m.ui_chapter_markdown({}, { locale: lang }),
        href: canonicalUrl(lang, markdownPath(section.sectionId)),
      },
    ],
  }
}
