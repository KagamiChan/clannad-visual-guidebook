import { LANGS, LANG_LABEL, loadCore } from './i18n'
import { manifest } from './manifest'
import { canonicalUrl, chapterIds, chapterPath, editorialPages, languageAlternates, markdownPath } from './public-pages'
import { markdownLink } from './chapter-markdown'

export function renderSitemap() {
  const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
  const paths = [...Object.values(editorialPages), '/guide/intro', ...chapterIds.map(chapterPath)]
  const entries = LANGS.flatMap(lang => paths.map(path => {
    const alternates = languageAlternates(path).map(({ hreflang, href }) =>
      '    <xhtml:link rel="alternate" hreflang="' + hreflang + '" href="' + escapeXml(href) + '" />')
    return ['  <url>', '    <loc>' + escapeXml(canonicalUrl(lang, path)) + '</loc>', ...alternates, '  </url>'].join('\n')
  }))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n')
}

export async function renderLlms() {
  const labels = {
    'zh-CN': { intro: '前言', home: '首页', timeline: '发行时间线', buy: '购买指南', about: '关于与署名' },
    en: { intro: 'Introduction', home: 'Home', timeline: 'Release timeline', buy: 'Buying guide', about: 'About and credits' },
    ja: { intro: 'はじめに', home: 'ホーム', timeline: '発売年表', buy: '購入案内', about: 'サイトとクレジット' },
  }
  const locales = await Promise.all(LANGS.map(async lang => {
    const core = await loadCore(lang)
    const pages = Object.entries(editorialPages).map(([key, path]) =>
      markdownLink(labels[lang][key as keyof typeof editorialPages], canonicalUrl(lang, path)))
    pages.push(markdownLink(labels[lang].intro, canonicalUrl(lang, '/guide/intro')))
    const chapters = manifest.routes.flatMap(route => route.sections.map(({ sectionId }) => {
      const name = [core[route.labelId ?? ''] ?? route.id, core['section.' + sectionId + '.title'] ?? sectionId]
      const title = [...new Set(name)].join(' · ')
      return '- ' + markdownLink(title, canonicalUrl(lang, markdownPath(sectionId))) +
        ' (' + markdownLink('HTML', canonicalUrl(lang, chapterPath(sectionId))) + ')'
    }))
    return ['## ' + LANG_LABEL[lang], '', '- ' + pages.join(' · '), ...chapters, '']
  }))
  return [
    '# CLANNAD',
    '',
    '> Public, localized chapters of the 2008 KamiKey/KeyFC guide, with Lean 4 verification for Steam build 6751983.',
    '',
    'Each Markdown file covers one chapter. Branch links identify possibilities from the current node. The HTML links are the canonical source pages.',
    '',
    ...locales.flat(),
  ].join('\n')
}
