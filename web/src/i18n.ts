// UI and domain localisation adapter for the Vite app.
//
// UI chrome is compiled by Paraglide from `web/messages/*.json` into one
// catalog module per locale. A catalog is fetched only for the active language;
// every message is still called with an explicit `{ locale }`, so no render
// depends on a mutable "active locale". Guide text (routes, sections, events)
// stays in the canonical lazy locale chunks under `data/locales`, loaded once
// per language and read synchronously through `coreValue`.
import type * as UiCatalogModule from './paraglide/messages/en.js'

export type Lang = 'zh-CN' | 'en' | 'ja'
export type LangKey = 'zh' | 'en' | 'ja'

export const LANGS: Lang[] = ['zh-CN', 'en', 'ja']
export const LANG_LABEL: Record<Lang, string> = {
  'zh-CN': '中文',
  en: 'English',
  ja: '日本語',
}
export const LANG_KEY: Record<Lang, LangKey> = { 'zh-CN': 'zh', en: 'en', ja: 'ja' }

type UiCatalog = typeof UiCatalogModule
type UiCatalogFn = (inputs: unknown) => string

const uiLoaders: Record<Lang, () => Promise<UiCatalog>> = {
  'zh-CN': () => import('./paraglide/messages/zh-CN.js'),
  en: () => import('./paraglide/messages/en.js'),
  ja: () => import('./paraglide/messages/ja.js'),
}

// One catalog promise per locale, mirroring the domain core below. The active
// catalog is loaded before its first render; a failed load is evicted so the
// next language selection can retry it.
const uiResources = new Map<Lang, Promise<UiCatalog>>()
const uiCatalogs = new Map<Lang, UiCatalog>()

export function loadUi(lang: Lang): Promise<UiCatalog> {
  const cached = uiResources.get(lang)
  if (cached) return cached
  const promise = uiLoaders[lang]().then((catalog) => {
    uiCatalogs.set(lang, catalog)
    return catalog
  })
  uiResources.set(lang, promise)
  promise.catch(() => {
    if (uiResources.get(lang) === promise) uiResources.delete(lang)
  })
  return promise
}

export type UiMessages = {
  [K in keyof UiCatalog]: UiCatalog[K] extends (inputs: infer I) => infer R
    ? (inputs: I, options?: { locale?: Lang }) => R
    : never
}

// Compiled message calls stay locale-explicit at every call site. The
// dispatcher resolves the requested catalog by locale, so concurrent renders
// for different loaded locales cannot overwrite one another.
export const m = new Proxy({} as UiMessages, {
  get(_target, key) {
    if (typeof key !== 'string') return undefined
    return (inputs: unknown, options?: { locale?: Lang }) => {
      const lang = options?.locale ?? 'zh-CN'
      const catalog = uiCatalogs.get(lang)
      if (!catalog) throw new Error('UI catalog not loaded: ' + lang)
      return (catalog[key as keyof UiCatalog] as unknown as UiCatalogFn)(inputs)
    }
  },
})

export type LocaleCore = {
  schemaVersion: number
  lang: LangKey
  functions?: string[]
  values: Record<string, string>
}

const coreLoaders = import.meta.glob<LocaleCore>('../../data/locales/*/core.json', {
  import: 'default',
})

// One immutable resource per locale, fetched lazily and shared by every
// component. The cache is keyed by the application locale, not by a mutable
// i18n instance, so concurrent renders for different locales cannot collide.
const coreResources = new Map<Lang, Promise<Readonly<Record<string, string>>>>()
const coreValues = new Map<Lang, Readonly<Record<string, string>>>()

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'zh-CN' || value === 'en' || value === 'ja'
}

/** Loads (once) the immutable domain core for a locale. */
export function loadCore(lang: Lang): Promise<Readonly<Record<string, string>>> {
  const cached = coreResources.get(lang)
  if (cached) return cached
  const loader = coreLoaders['../../data/locales/' + LANG_KEY[lang] + '/core.json']
  const promise = (
    loader ? loader() : Promise.reject(Error('Missing locale core: ' + LANG_KEY[lang]))
  ).then((core) => {
    const values = Object.freeze({ ...core.values })
    coreValues.set(lang, values)
    return values
  })
  coreResources.set(lang, promise)
  promise.catch(() => {
    // Let a later language switch retry a failed fetch.
    if (coreResources.get(lang) === promise) coreResources.delete(lang)
  })
  return promise
}

/** Domain value lookup (`route.*`, `event.*`, `section.*`, `legacy.*`). */
export function coreValue(lang: Lang, id: string, fallback = ''): string {
  return coreValues.get(lang)?.[id] ?? fallback
}

export function routeLabel(lang: Lang, routeId: string): string {
  return coreValue(lang, 'route.' + routeId + '.label', routeId)
}

// Static references keep every kind message in the compiled catalog while
// still allowing the chart's dynamic `node.kind` lookup.
const KIND_MESSAGES = {
  date: m.ui_kinds_date,
  selection: m.ui_kinds_selection,
  condition: m.ui_kinds_condition,
  option: m.ui_kinds_option,
  block: m.ui_kinds_block,
  quit: m.ui_kinds_quit,
  jump: m.ui_kinds_jump,
  title_badge: m.ui_kinds_title_badge,
}

/** Node-kind label used by the chart meta line and the search index. */
export function kindLabel(lang: Lang, kind: string): string {
  const message = KIND_MESSAGES[kind as keyof typeof KIND_MESSAGES]
  return message ? message({}, { locale: lang }) : kind
}

export function initialLang(): Lang {
  try {
    const stored = localStorage.getItem('clannad:lang')
    if (isLang(stored)) return stored
  } catch {}
  return 'zh-CN'
}
