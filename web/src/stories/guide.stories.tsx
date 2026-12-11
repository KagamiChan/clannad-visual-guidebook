import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@/components/ui/button'
import { CommentBody } from '../comment-body'
import { GuideDialog } from '../guide-dialog'
import type { Lang } from '../i18n'
import { manifest } from '../manifest'
import type { GraphNode } from '../types'
import { storyLocale } from './story-locale'

const meta = {
  title: 'Guide/GuideDialog & CommentBody',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const marks = manifest.assets?.eventMarks ?? []
const noEvents = marks.map(() => false)

const comment: NonNullable<GraphNode['comment']> = {
  number: '8',
  title: 'Ask Kyou to come along',
  summary:
    'Kyou is waiting by the school gate. Choosing to follow her opens the Fujibayashi route and changes the next day’s available scenes.',
  caution:
    'Do not pick this if you still need the Sunohara baseball event on April 22; the two branches cannot both be seen in one playthrough.',
  selectSegments: [
    { kind: 'ref', text: 'Follow Kyou', color: 'blue', ref: { kind: 'route', routeId: 'fujibayashi' } },
    { kind: 'text', text: '  ·  ' },
    { kind: 'emphasis', text: 'Stay with Nagisa', color: 'red' },
  ],
  events: noEvents.map((_, index) => index === 1 || index === 4),
  eventNote: 'Both marks are optional and only affect the route gallery.',
  optionGroups: [
    {
      choices: [
        { text: 'Follow Kyou', style: '+' },
        { text: 'Stay with Nagisa', style: '-' },
        { text: 'Go home', style: '' },
      ],
      events: noEvents.map((_, index) => index === 2),
      eventNote: '',
    },
    {
      choices: [
        { text: 'Apologise', style: '+' },
        { text: 'Say nothing', style: '-' },
      ],
      events: noEvents,
      eventNote: 'This second choice only appears on the Kyou branch.',
    },
  ],
}

export const CommentBodyStory: Story = {
  name: 'CommentBody',
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <div className="drawer w-[min(420px,100%)] rounded-xl border border-[var(--border-soft)] bg-white p-5 leading-[1.65]">
        <small className="inline-flex items-center gap-1.5 text-[0.78rem] text-[var(--ink-muted)]">
          <span>April 21</span>
          <span aria-hidden="true">/</span>
          <span>Note 8</span>
        </small>
        <h2 className="mt-1.5 mb-2 text-[1.22rem] leading-[1.3] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
          {comment.title}
        </h2>
        <CommentBody comment={comment} lang={lang} />
      </div>
    )
  },
}

function GuideDialogDemo({ initialOpen = false, lang }: { initialOpen?: boolean; lang: Lang }) {
  const [open, setOpen] = useState(initialOpen)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open guide dialog</Button>
      <GuideDialog open={open} onOpenChange={setOpen} lang={lang} />
    </>
  )
}

export const GuideDialogStory: Story = {
  name: 'GuideDialog',
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return <GuideDialogDemo initialOpen lang={lang} />
  },
}

export const GuideDialogClosed: Story = {
  name: 'GuideDialog (closed)',
  render: (_args, { globals }) => <GuideDialogDemo lang={storyLocale(globals)} />,
}
