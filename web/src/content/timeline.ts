import { editions } from './editions'

export const timeline = [
  {
    id: 'windows',
    date: '2004-04-28',
    source: 'https://key.visualarts.gr.jp/product/clannad/',
  },
  {
    id: 'steam',
    date: '2015-11-23',
    source: editions.steam.url,
  },
  {
    id: 'switch',
    date: '2019-07-04',
    source: editions.switch.url,
  },
] as const

export type TimelineId = (typeof timeline)[number]['id']
