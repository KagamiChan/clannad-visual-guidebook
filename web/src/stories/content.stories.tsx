import type { Meta, StoryObj } from '@storybook/react-vite'
import AboutEn from '../content/about.en.mdx'
import AboutJa from '../content/about.ja.mdx'
import AboutZh from '../content/about.zh-CN.mdx'
import BuyEn from '../content/buy.en.mdx'
import BuyJa from '../content/buy.ja.mdx'
import BuyZh from '../content/buy.zh-CN.mdx'
import { ContentProse } from '../content/components'
import TimelineEn from '../content/timeline.en.mdx'
import TimelineJa from '../content/timeline.ja.mdx'
import TimelineZh from '../content/timeline.zh-CN.mdx'
import { storyLocale } from './story-locale'

const meta = {
  title: 'Site/MDX content',
  args: {},
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const timelines = { 'zh-CN': TimelineZh, en: TimelineEn, ja: TimelineJa }
const editions = { 'zh-CN': BuyZh, en: BuyEn, ja: BuyJa }
const credits = { 'zh-CN': AboutZh, en: AboutEn, ja: AboutJa }

export const ReleaseTimeline: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return <ContentProse Content={timelines[lang]} lang={lang} />
  },
}

export const StoreEditions: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return <ContentProse Content={editions[lang]} lang={lang} />
  },
}

export const Credits: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return <ContentProse Content={credits[lang]} lang={lang} />
  },
}
