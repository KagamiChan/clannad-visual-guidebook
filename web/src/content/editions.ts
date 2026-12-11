import type { Lang } from '../i18n'

export type TextLanguage = 'zh-Hans' | 'en' | 'ja'
export type SaveCompatibility = 'steam-zh' | 'none'

export type Edition = {
  platform: string
  publisher: string
  releaseDate: string
  textLanguages: readonly TextLanguage[]
  voice: 'ja-full'
  saveReader: SaveCompatibility
  url: string
  localeUrls?: Partial<Record<Lang, string>>
  officialUrl?: string
}

export const editions = {
  steam: {
    platform: 'Steam',
    publisher: 'Sekai Project',
    releaseDate: '2015-11-23',
    textLanguages: ['zh-Hans', 'en'],
    voice: 'ja-full',
    saveReader: 'steam-zh',
    url: 'https://store.steampowered.com/app/324160/CLANNAD/',
  },
  switch: {
    platform: 'Nintendo Switch',
    publisher: 'PROTOTYPE',
    releaseDate: '2019-07-04',
    textLanguages: ['ja', 'en'],
    voice: 'ja-full',
    saveReader: 'none',
    url: 'https://www.nintendo.com/us/store/products/clannad-switch/',
    localeUrls: {
      'zh-CN': 'https://store-jp.nintendo.com/item/software/D70010000016445',
      ja: 'https://store-jp.nintendo.com/item/software/D70010000016445',
    },
    officialUrl: 'https://www.prot.co.jp/switch/clannad/',
  },
  ps4: {
    platform: 'PlayStation 4',
    publisher: 'PROTOTYPE',
    releaseDate: '2018-06-14',
    textLanguages: ['ja', 'en'],
    voice: 'ja-full',
    saveReader: 'none',
    url: 'https://www.prot.co.jp/ps4/clannad/',
  },
} as const satisfies Record<string, Edition>

export type EditionId = keyof typeof editions

export function editionStoreUrl(id: EditionId, lang: Lang): string {
  const edition: Edition = editions[id]
  return edition.localeUrls?.[lang] ?? edition.url
}
