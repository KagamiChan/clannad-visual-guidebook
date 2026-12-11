type Edition = { platform: string; publisher: string; url: string }

export const editions = {
  steam: {
    platform: 'Steam',
    publisher: 'Sekai Project',
    url: 'https://store.steampowered.com/app/324160/CLANNAD/',
  },
  switch: {
    platform: 'Nintendo Switch',
    publisher: 'PROTOTYPE',
    url: 'https://www.nintendo.com/us/store/products/clannad-switch/',
  },
} as const satisfies Record<string, Edition>

export type EditionId = keyof typeof editions
