import { companions, editions } from './editions'

export type TimelineCategory = 'pc' | 'console' | 'anime' | 'update' | 'audio' | 'print'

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
    id: 'ost',
    date: '2004-08-13',
    category: 'audio',
    source: 'https://key.soundslabel.com/ksl_html/ksl0014/ksl0014.html',
  },
  {
    id: 'serial',
    date: '2004-09',
    category: 'print',
    source: 'https://www.prot.co.jp/similarities/clannad_doramacd/index.html',
  },
  {
    id: 'comic',
    date: '2005-11-07',
    category: 'print',
    source: 'https://ndlsearch.ndl.go.jp/books/R100000002-I000008152373',
  },
  {
    id: 'tomoyo',
    date: '2005-11-25',
    category: 'pc',
    source: 'https://key.visualarts.gr.jp/product/tomoyo/',
  },
  {
    id: 'stories',
    date: '2005-11-25',
    category: 'print',
    source: 'https://store.kadokawa.co.jp/shop/g/g200510000374/',
  },
  {
    id: 'ps2',
    date: '2006-02-23',
    category: 'console',
  },
  {
    id: 'frontier',
    date: '2007-04-25',
    category: 'audio',
    source: 'https://www.fwinc.co.jp/cd/30810/',
  },
  {
    id: 'prototype',
    date: '2007-07-25',
    category: 'audio',
    source: 'https://www.prot.co.jp/similarities/clannad_doramacd/index.html',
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
    id: 'radio',
    date: '2007-10-05',
    category: 'audio',
    source: 'https://www.tbs.co.jp/clannad/clannad1/01news/news.html',
  },
  {
    id: 'fujii',
    date: '2008-02-21',
    category: 'print',
    source: 'https://ndlsearch.ndl.go.jp/books/R100000002-I000009467797',
  },
  {
    id: 'shaa',
    date: '2008-02-27',
    category: 'print',
    source: 'https://store.kadokawa.co.jp/shop/series/series00045501',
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
    id: 'dearest',
    date: '2008-10-07',
    category: 'print',
    source: 'https://www.hanmoto.com/bd/isbn/9784047125704',
  },
  {
    id: 'memorial',
    date: '2010-05-28',
    category: 'pc',
    source: 'https://key.visualarts.gr.jp/product/clannad/',
  },
  {
    id: 'pspFirst',
    date: '2010-06-03',
    category: 'console',
    source: 'https://www.prot.co.jp/psp/clannad_hikari/',
  },
  {
    id: 'pspLast',
    date: '2010-07-15',
    category: 'console',
    source: 'https://www.prot.co.jp/psp/clannad_hikari/',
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
    id: 'side',
    date: '2016-06-02',
    category: 'pc',
    source: companions[0].url,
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
  {
    id: 'reissue',
    date: '2020-04-30',
    category: 'print',
    source: 'https://store.kadokawa.co.jp/shop/g/g321912000659/',
  },
] as const satisfies readonly TimelineMilestone[]

export type TimelineId = (typeof timeline)[number]['id']
