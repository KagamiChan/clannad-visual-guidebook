import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Lang } from '../i18n'
import { SearchPalette } from '../search-palette'
import { storyLocale } from './story-locale'

const meta = {
  title: 'Guide/Search palette',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function PaletteDemo({ lang }: { lang: Lang }) {
  const [target, setTarget] = useState('')
  return (
    <>
      <div className="topbar flex items-center gap-4 rounded-t-xl px-4 py-2">
        <span className="wordmark">
          <span className="wordmark-orb" aria-hidden="true" />
          <span>CLANNAD</span>
        </span>
        <SearchPalette lang={lang} onSelect={(section, node) => setTarget(section + '?node=' + node)} />
      </div>
      {target && <output className="block p-4 text-sm">{target}</output>}
    </>
  )
}

export const ChapterSearch: Story = {
  render: (_args, { globals }) => <PaletteDemo lang={storyLocale(globals)} />,
}
