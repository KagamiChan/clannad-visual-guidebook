import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  FlowchartNodeCard,
  type FlowchartNodeCardProps,
} from '../flowchart-node-card'
import { kindLabel, type Lang } from '../i18n'
import { storyLocale } from './story-locale'

const meta = {
  title: 'Guide/FlowchartNodeCard',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const kinds = [
  'date',
  'selection',
  'option',
  'condition',
  'block',
  'title_badge',
  'quit',
]

function CardFrame({ children, width = 264, height = 132 }: { children: ReactNode; width?: number; height?: number }) {
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        border: '1px dashed var(--border-soft)',
        borderRadius: 12,
        background: 'var(--bg-canvas)',
      }}
    >
      {children}
    </div>
  )
}

type SampleCardProps = Partial<Omit<FlowchartNodeCardProps, 'lang' | 'onPrimary'>> & {
  title?: string
  kind?: string
}

function SampleCard({ title, kind = 'selection', ...props }: SampleCardProps & { lang: Lang }) {
  return (
    <FlowchartNodeCard
      title={title ?? 'Sample node'}
      kind={kind}
      onPrimary={() => {}}
      style={{ left: 16, top: 16 }}
      {...props}
    />
  )
}

export const AllKinds: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {kinds.map((kind) => (
          <div key={kind} style={{ display: 'grid', gap: 6 }}>
            <code style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{kind}</code>
            <CardFrame>
              <SampleCard
                lang={lang}
                kind={kind}
                title={kindLabel(lang, kind)}
                badges={
                  kind === 'selection' || kind === 'option'
                    ? [{ effect: 'enter', label: '' }]
                    : undefined
                }
              />
            </CardFrame>
          </div>
        ))}
      </div>
    )
  },
}

export const States: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {[
          { label: 'default', props: {} },
          { label: 'visited', props: { visited: true } },
          { label: 'met', props: { met: true } },
          { label: 'met + visited', props: { met: true, visited: true } },
          { label: 'focused', props: { focused: true } },
          { label: 'muted', props: { muted: true } },
        ].map((state) => (
          <div key={state.label} style={{ display: 'grid', gap: 6 }}>
            <code style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{state.label}</code>
            <CardFrame>
              <SampleCard
                lang={lang}
                kind="selection"
                title="Visited or filtered node"
                {...state.props}
              />
            </CardFrame>
          </div>
        ))}
      </div>
    )
  },
}

export const BadgesAndActions: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <CardFrame width={300} height={265}>
        <SampleCard
          lang={lang}
          kind="selection"
          title="Tell Kyou you were worried"
          badges={[
            { effect: 'enter', label: 'Kyou' },
            { effect: 'exit', label: 'Ryou' },
            { effect: 'untrigger', label: 'Hidden route' },
          ]}
          events={['Basketball', '64HIT']}
          asideNotes={['Only appears after the baseball scene.']}
          commentNumber="8"
          jumps={[
            { label: 'April 22', onJump: () => {} },
            { label: 'April 24', onJump: () => {} },
          ]}
          onComment={() => {}}
        />
      </CardFrame>
    )
  },
}

export const DateExit: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <CardFrame width={300}>
        <SampleCard
          lang={lang}
          kind="date"
          dateExit
          title="April 21 · evening"
          commentNumber="12"
          onComment={() => {}}
          jumps={[{ label: 'Ignored on date exits', onJump: () => {} }]}
        />
      </CardFrame>
    )
  },
}

export const LongTitle: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <CardFrame width={300} height={170}>
        <SampleCard
          lang={lang}
          kind="condition"
          title="Only when you have already seen the scene with Nagisa in the clubroom after school"
        />
      </CardFrame>
    )
  },
}
