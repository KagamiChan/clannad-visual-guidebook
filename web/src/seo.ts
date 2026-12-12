import { m, routeLabel, type Lang } from './i18n'
import { canonicalUrl, chapterPath, editorialPages, languageAlternates, markdownPath, siteOrigin, type EditorialPage } from './public-pages'
import type { Section } from './types'

const editorial = {
  'zh-CN': {
    home: ['CLANNAD 游戏与攻略', '了解 Key 的视觉小说《CLANNAD》，浏览发行时间线、正版购买指南和多语言流程攻略。'],
    timeline: ['CLANNAD 发行时间线', '按日期查阅《CLANNAD》游戏各版本的发行记录及动画改编。'],
    buy: ['购买 CLANNAD', '比较《CLANNAD》的正版游戏版本、支持语言和官方购买渠道。'],
    about: ['关于本站与制作人员', '查阅 2008 年《CLANNAD》攻略本制作人员、翻译署名和 Steam 版剧本验证说明。'],
  },
  en: {
    home: ['CLANNAD game and walkthrough', 'Explore Key’s visual novel CLANNAD, its release history, official editions and multilingual walkthrough.'],
    timeline: ['CLANNAD release timeline', 'Browse the dated releases of CLANNAD game editions and anime adaptations.'],
    buy: ['Where to buy CLANNAD', 'Compare official editions of CLANNAD, supported languages and storefronts.'],
    about: ['About the guide and credits', 'Credits for the 2008 CLANNAD guide, its translation and Steam script verification.'],
  },
  ja: {
    home: ['CLANNAD ゲーム紹介・攻略', 'Key のビジュアルノベル『CLANNAD』の作品紹介、発売年表、購入案内、多言語攻略ガイド。'],
    timeline: ['CLANNAD 発売年表', '『CLANNAD』の各ゲーム版の発売日とアニメ化の記録を時系列で紹介します。'],
    buy: ['CLANNAD の購入', '『CLANNAD』の正規版、対応言語、公式ストアを比較できます。'],
    about: ['サイトについて・制作スタッフ', '2008年版『CLANNAD』攻略ガイドの制作スタッフ、翻訳協力者、Steam 版シナリオの検証について。'],
  },
} satisfies Record<Lang, Record<EditorialPage, [string, string]>>

const social = {
  'zh-CN': { locale: 'zh_CN', site: 'CLANNAD 视觉攻略本', alt: 'CLANNAD 攻略本与金色光玉徽记' },
  en: { locale: 'en_US', site: 'CLANNAD Visual Guidebook', alt: 'CLANNAD Visual Guidebook and its golden Light Orb emblem' },
  ja: { locale: 'ja_JP', site: 'CLANNAD ビジュアル攻略ガイド', alt: 'CLANNAD 攻略ガイドと金色の光の玉のエンブレム' },
} satisfies Record<Lang, { locale: string; site: string; alt: string }>
const socialImage = siteOrigin + '/og-card.jpg'

function metadata(lang: Lang, path: string, title: string, description: string, type: 'website' | 'article') {
  const url = canonicalUrl(lang, path)
  const { locale, site, alt } = social[lang]
  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: type },
      { property: 'og:site_name', content: site },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: url },
      { property: 'og:locale', content: locale },
      { property: 'og:image', content: socialImage },
      { property: 'og:image:type', content: 'image/jpeg' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: alt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: socialImage },
      { name: 'twitter:image:alt', content: alt },
    ],
    links: [
      { rel: 'canonical', href: url },
      ...languageAlternates(path).map(({ hreflang, href }) => ({ rel: 'alternate', hrefLang: hreflang, href })),
    ],
  }
}

export function editorialHead(page: EditorialPage) {
  return ({ match }: { match: { context: { lang: Lang } } }) => {
    const { lang } = match.context
    const [title, description] = editorial[lang][page]
    return metadata(lang, editorialPages[page], title.includes('CLANNAD') ? title : title + ' · CLANNAD', description, 'website')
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
  const head = metadata(lang, chapterPath(section.sectionId), context + ' · CLANNAD', descriptions[lang], 'article')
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

export function introHead({ match }: { match: { context: { lang: Lang } } }) {
  const locale = { locale: match.context.lang }
  return metadata(locale.locale, '/guide/intro', m.ui_intro({}, locale) + ' · CLANNAD',
    m.ui_intro_description({}, locale), 'article')
}
