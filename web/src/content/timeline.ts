import { editions } from './editions'

export type TimelineCategory = 'pc' | 'console' | 'anime' | 'update'

export type TimelineMilestone = {
  id: string
  date: string
  category: TimelineCategory
  source?: string
}

export const timeline = [
  {
    id: 'windows',
    date: '2004-04-28',
    category: 'pc',
    source: 'https://key.visualarts.gr.jp/product/clannad/',
  },
  {
    id: 'ps2',
    date: '2006-02-23',
    category: 'console',
  },
  {
    id: 'film',
    date: '2007-09-15',
    category: 'anime',
    source: 'https://lineup.toei-anim.co.jp/ja/movie/clannad-movie/',
  },
  {
    id: 'anime-s1',
    date: '2007-10-04',
    category: 'anime',
    source: 'https://www.tbs.co.jp/clannad/clannad1/',
  },
  {
    id: 'full-voice',
    date: '2008-02-29',
    category: 'pc',
    source: 'https://key.visualarts.gr.jp/product/clannad/',
  },
  {
    id: 'psp',
    date: '2008-05-29',
    category: 'console',
    source: 'https://www.prot.co.jp/psp/clannad/',
  },
  {
    id: 'xbox360',
    date: '2008-08-28',
    category: 'console',
    source: 'https://www.prot.co.jp/xbox/clannad/',
  },
  {
    id: 'anime-after-story',
    date: '2008-10-02',
    category: 'anime',
    source: 'https://www.tbs.co.jp/clannad/',
  },
  {
    id: 'memorial',
    date: '2010-05-28',
    category: 'pc',
    source: 'https://key.visualarts.gr.jp/product/clannad/',
  },
  {
    id: 'ps3',
    date: '2011-04-21',
    category: 'console',
    source: 'https://www.prot.co.jp/ps3/clannad/',
  },
  {
    id: 'psvita',
    date: '2014-08-14',
    category: 'console',
    source: 'https://www.prot.co.jp/psv/clannad/',
  },
  {
    id: 'steam',
    date: '2015-11-23',
    category: 'pc',
    source: editions.steam.stores[0].url,
  },
  {
    id: 'ps4',
    date: '2018-06-14',
    category: 'console',
    source: editions.ps4.officialUrl,
  },
  {
    id: 'switch',
    date: '2019-07-04',
    category: 'console',
    source: editions.switch.officialUrl,
  },
  {
    id: 'steam-zh',
    date: '2019-10-18',
    category: 'update',
    source: 'https://store.steampowered.com/news/app/324160/view/2404285581865974463',
  },
] as const satisfies readonly TimelineMilestone[]

export type TimelineId = (typeof timeline)[number]['id']
