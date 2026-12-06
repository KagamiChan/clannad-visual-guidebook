import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { SideSheet } from '@/components/ui/sheet'
import type { Lang } from '@/i18n'
import { manifest } from '@/manifest'
import { ProgressPanel, type LoadedSaveReport } from '@/progress-panel'
import { storyLocale } from './story-locale'

const marks = manifest.assets?.eventMarks ?? []

const GLOBAL_REPORT: LoadedSaveReport = {
  fileName: 'global.sav',
  kind: 'global',
  facts: [
    { key: 'orbs', value: '13' },
    { key: 'master', value: 'true' },
    { key: 'hit64', value: 'true' },
  ],
  import: {
    inspectOnly: false,
    orbs: 13,
    events: ['Master', '64HIT'],
  },
}

const SLOT_REPORT: LoadedSaveReport = {
  fileName: '0000.sav',
  kind: 'slot',
  facts: [
    { key: 'savedAt', value: '2026-12-06 21:30' },
    { key: 'title', value: '4月20日' },
    { key: 'scene', value: 'seen0420' },
  ],
  import: {
    inspectOnly: true,
    events: [],
  },
}

function ProgressSheetDemo({
  lang,
  visitedCount,
  initialOrbs,
  initialEvents,
  saveError = false,
  saveReport = null,
  minHeight = 780,
}: {
  lang: Lang
  visitedCount: number
  initialOrbs: number
  initialEvents: string[]
  saveError?: boolean
  saveReport?: LoadedSaveReport | null
  minHeight?: number
}) {
  const [orbs, setOrbs] = useState(initialOrbs)
  const [events, setEvents] = useState(initialEvents)
  return (
    <div style={{ position: 'relative', minHeight, background: 'var(--bg-canvas)' }}>
      <SideSheet label="Progress" closeLabel="Close" onClose={() => {}}>
        <ProgressPanel
          lang={lang}
          visitedCount={visitedCount}
          orbCount={orbs}
          onOrbCountChange={setOrbs}
          marks={marks}
          checkedKeys={events}
          onToggleEvent={(mark) =>
            setEvents((old) =>
              old.includes(mark) ? old.filter((k) => k !== mark) : [...old, mark],
            )
          }
          saveBusy={false}
          saveError={saveError}
          saveReport={saveReport}
          onImportSave={() => {}}
        />
      </SideSheet>
    </div>
  )
}

const meta = {
  title: 'Guide/ProgressPanel',
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: (_args, { globals }) => (
    <ProgressSheetDemo
      lang={storyLocale(globals)}
      visitedCount={42}
      initialOrbs={6}
      initialEvents={['Master']}
    />
  ),
}

export const GlobalSaveImported: Story = {
  render: (_args, { globals }) => (
    <ProgressSheetDemo
      lang={storyLocale(globals)}
      visitedCount={88}
      initialOrbs={13}
      initialEvents={['Master', '64HIT']}
      saveReport={GLOBAL_REPORT}
      minHeight={880}
    />
  ),
}

export const SlotSaveInspected: Story = {
  render: (_args, { globals }) => (
    <ProgressSheetDemo
      lang={storyLocale(globals)}
      visitedCount={12}
      initialOrbs={4}
      initialEvents={[]}
      saveReport={SLOT_REPORT}
      minHeight={840}
    />
  ),
}

export const InvalidSaveError: Story = {
  render: (_args, { globals }) => (
    <ProgressSheetDemo
      lang={storyLocale(globals)}
      visitedCount={5}
      initialOrbs={2}
      initialEvents={[]}
      saveError={true}
    />
  ),
}
