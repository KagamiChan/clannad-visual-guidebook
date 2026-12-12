import type { Lang } from '../i18n'

export type TextLanguage = 'zh-Hans' | 'en' | 'ja'
export type SaveCompatibility = 'steam-zh' | 'none'

type StoreLink = {
  region: string
  url: string
  label?: Record<Lang, string>
}

const physical = { 'zh-CN': '日本实体版', en: 'Japan · Physical', ja: '国内パッケージ版' }

function playStationStores(product: string, locales: string[]): StoreLink[] {
  return locales.map(locale => ({
    region: locale.slice(-2).toUpperCase(),
    url: `https://store.playstation.com/${locale}/product/${product}`,
  }))
}

export const companions = [
  { title: 'CLANNAD Side Stories', url: 'https://store.steampowered.com/app/420100/CLANNAD_Side_Stories/' },
  { title: "Tomoyo After ~It's a Wonderful Life~ English Edition", url: 'https://store.steampowered.com/app/462990/' },
  { title: 'CLANNAD - Original Soundtrack', url: 'https://store.steampowered.com/app/416930/CLANNAD_Original_Soundtrack/' },
] as const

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
      { region: 'JP', url: 'https://store-jp.nintendo.com/item/software/D70010000016445' },
      { region: 'US', url: 'https://www.nintendo.com/us/store/products/clannad-switch/' },
      { region: 'CA', url: 'https://www.nintendo.com/en-ca/store/products/clannad-switch/' },
      { region: 'MX', url: 'https://www.nintendo.com/es-mx/store/products/clannad-switch/' },
      { region: 'GB', url: 'https://www.nintendo.com/en-gb/Games/Nintendo-Switch-download-software/CLANNAD-1583565.html' },
      { region: 'AU', url: 'https://ec.nintendo.com/AU/en/titles/70010000016443' },
      { region: 'NZ', url: 'https://ec.nintendo.com/NZ/en/titles/70010000016443' },
      { region: 'DE', url: 'https://www.nintendo.com/de-de/Spiele/Nintendo-Switch-Download-Software/CLANNAD-1583565.html' },
      { region: 'FR', url: 'https://www.nintendo.com/fr-fr/Jeux/Jeux-a-telecharger-sur-Nintendo-Switch/CLANNAD-1583565.html' },
      { region: 'ES', url: 'https://www.nintendo.com/es-es/Juegos/Programas-descargables-Nintendo-Switch/CLANNAD-1583565.html' },
      { region: 'IT', url: 'https://www.nintendo.com/it-it/Giochi/Giochi-scaricabili-per-Nintendo-Switch/CLANNAD-1583565.html' },
      { region: 'NL', url: 'https://www.nintendo.com/nl-nl/Games/Nintendo-Switch-download-software/CLANNAD-1583565.html' },
      { region: 'PT', url: 'https://www.nintendo.com/pt-pt/Jogos/Aplicacoes-de-download-da-Nintendo-Switch/CLANNAD-1583565.html' },
      { region: 'AT', url: 'https://www.nintendo.com/de-at/Spiele/Nintendo-Switch-Download-Software/CLANNAD-1583565.html' },
      { region: 'BE', url: 'https://www.nintendo.com/fr-be/Jeux/Jeux-a-telecharger-sur-Nintendo-Switch/CLANNAD-1583565.html' },
      { region: 'CH', url: 'https://www.nintendo.com/de-ch/Spiele/Nintendo-Switch-Download-Software/CLANNAD-1583565.html' },
      { region: 'physical', label: physical, url: 'https://www.sofmap.com/product_detail.aspx?sku=19127259' },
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
      ...playStationStores('JP0548-CUSA11232_00-0000000000000000', ['ja-jp']),
      ...playStationStores('JP0548-CUSA11232_00-ASIA000000000000', [
        'en-hk', 'zh-hant-tw', 'en-sg', 'en-id', 'en-my', 'en-th',
      ]),
      ...playStationStores('UP4479-CUSA10942_00-0000000000000000', ['en-us', 'en-ca']),
      ...playStationStores('EP4680-CUSA11040_00-0000000000000000', [
        'en-gb', 'en-au', 'en-nz', 'de-de', 'fr-fr', 'de-at', 'en-bg', 'en-hr', 'en-cy',
        'en-cz', 'en-gr', 'en-hu', 'en-is', 'en-in', 'en-ie', 'en-il', 'en-mt', 'en-ro',
        'en-sk', 'en-si', 'en-za',
      ]),
      { region: 'physical', label: physical, url: 'https://www.sofmap.com/product_detail.aspx?sku=17808318' },
    ],
    officialUrl: 'https://www.prot.co.jp/ps4/clannad/',
  },
} as const satisfies Record<string, Edition>

export type EditionId = keyof typeof editions
