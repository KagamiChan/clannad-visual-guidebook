import type { Lang } from '../i18n'

export type TextLanguage = 'zh-Hans' | 'en' | 'ja'
export type SaveCompatibility = 'steam-zh' | 'none'

type StoreLink = {
  region: 'global' | 'JP' | 'US' | 'UK' | 'HK'
  url: string
  label: Record<Lang, string>
}

const regions = {
  JP: { 'zh-CN': '日本', en: 'Japan', ja: '日本' },
  US: { 'zh-CN': '美国', en: 'US', ja: '米国' },
  UK: { 'zh-CN': '英国', en: 'UK', ja: '英国' },
  HK: { 'zh-CN': '香港', en: 'Hong Kong', ja: '香港' },
}

export type Edition = {
  platform: string
  publisher: string
  releaseDate: string
  textLanguages: readonly TextLanguage[]
  voice: 'ja-full'
  saveReader: SaveCompatibility
  stores: readonly StoreLink[]
  compatNote?: Record<Lang, string>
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
    stores: [
      {
        region: 'global',
        url: 'https://store.steampowered.com/app/324160/CLANNAD/',
        label: { 'zh-CN': '前往 Steam', en: 'View on Steam', ja: 'Steam で見る' },
      },
    ],
  },
  switch: {
    platform: 'Nintendo Switch',
    publisher: 'PROTOTYPE',
    releaseDate: '2019-07-04',
    textLanguages: ['ja', 'en'],
    voice: 'ja-full',
    saveReader: 'none',
    stores: [
      {
        region: 'JP',
        label: regions.JP,
        url: 'https://store-jp.nintendo.com/item/software/D70010000016445',
      },
      {
        region: 'US',
        label: regions.US,
        url: 'https://www.nintendo.com/us/store/products/clannad-switch/',
      },
      {
        region: 'UK',
        label: regions.UK,
        url: 'https://www.nintendo.com/en-gb/Games/Nintendo-Switch-download-software/CLANNAD-1583565.html',
      },
    ],
    officialUrl: 'https://www.prot.co.jp/switch/clannad/',
  },
  ps4: {
    platform: 'PlayStation 4',
    publisher: 'PROTOTYPE',
    releaseDate: '2018-06-14',
    textLanguages: ['ja', 'en'],
    voice: 'ja-full',
    saveReader: 'none',
    compatNote: { 'zh-CN': '兼容 PS5', en: 'PS5 compatible', ja: 'PS5 互換対応' },
    stores: [
      {
        region: 'JP',
        label: regions.JP,
        url: 'https://store.playstation.com/ja-jp/product/JP0548-CUSA11232_00-0000000000000000',
      },
      {
        region: 'US',
        label: regions.US,
        url: 'https://store.playstation.com/en-us/product/UP4479-CUSA10942_00-0000000000000000',
      },
      {
        region: 'UK',
        label: regions.UK,
        url: 'https://store.playstation.com/en-gb/product/EP4680-CUSA11040_00-0000000000000000',
      },
      {
        region: 'HK',
        label: regions.HK,
        url: 'https://store.playstation.com/en-hk/product/JP0548-CUSA11232_00-ASIA000000000000',
      },
    ],
    officialUrl: 'https://www.prot.co.jp/ps4/clannad/',
  },
} as const satisfies Record<string, Edition>

export type EditionId = keyof typeof editions
