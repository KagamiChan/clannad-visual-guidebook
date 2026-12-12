import { useAtomValue } from 'jotai'
import { useMemo, useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { SideSheet } from '@/components/ui/sheet'
import { CompanionPanel, buildActivePlan, toggleProgress, type LoadedSaveReport } from '@/companion-panel'
import type { Lang } from '@/i18n'
import { manifest } from '@/manifest'
import type { RunHistory } from '@/path-planner'
import { countOrbs, PLANNER_CLEAR_FLAGS, setOrbCount } from '@/save'
import { plannerReplayAtom, type CompanionTab } from '@/state'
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
  sync: {
    orbsBefore: 6,
    orbsAfter: 13,
    orbsChanged: true,
    clearedTotal: 14,
    schoolClearsCount: 12,
    clearsChanged: true,
    addedEvents: ['64HIT'],
    anyChange: true,
  },
}

const BLANK_GLOBAL_REPORT: LoadedSaveReport = {
  fileName: 'global.sav',
  kind: 'global',
  facts: [
    { key: 'orbs', value: '0' },
    { key: 'master', value: 'false' },
    { key: 'hit64', value: 'false' },
  ],
  import: {
    inspectOnly: false,
    orbs: 0,
    events: [],
    clears: PLANNER_CLEAR_FLAGS.map(flag => ({ flag, cleared: false })),
  },
  sync: {
    orbsBefore: 0,
    orbsAfter: 0,
    orbsChanged: false,
    clearedTotal: 0,
    schoolClearsCount: 0,
    clearsChanged: false,
    addedEvents: [],
    anyChange: false,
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

function CompanionSheetDemo({
  lang,
  initialTab = 'plan',
  initialTarget = '',
  visitedCount = 42,
  initialOrbs = 6,
  initialProgress = ['Master'],
  saveError = false,
  saveReport = null,
  minHeight = 820,
}: {
  lang: Lang
  initialTab?: CompanionTab
  initialTarget?: string
  visitedCount?: number
  initialOrbs?: number
  initialProgress?: string[]
  saveError?: boolean
  saveReport?: LoadedSaveReport | null
  minHeight?: number
}) {
  const [tab, setTab] = useState<CompanionTab>(initialTab)
  const [target, setTarget] = useState(initialTarget)
  const [progress, setProgress] = useState<string[]>(() =>
    setOrbCount(initialProgress, initialOrbs),
  )
  const [history, setHistory] = useState<RunHistory>({})
  const [overlay, setOverlay] = useState(true)
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set())
  const replay = useAtomValue(plannerReplayAtom) === target
  const plan = useMemo(
    () => (target ? buildActivePlan(target, progress, history, replay) : undefined),
    [target, progress, history, replay],
  )
  const orbCount = countOrbs(progress)

  return (
    <div style={{ position: 'relative', minHeight, background: 'var(--bg-canvas)' }}>
      <SideSheet label="My Guide" closeLabel="Close" onClose={() => {}}>
        <CompanionPanel
          lang={lang}
          tab={tab}
          onTabChange={setTab}
          focus=""
          target={target}
          onTarget={setTarget}
          plan={plan}
          progress={progress}
          visitedCount={visitedCount}
          orbCount={orbCount}
          onOrbCountChange={(next) => setProgress((old) => setOrbCount(old, next))}
          marks={marks}
          onToggle={(key) => setProgress(old => toggleProgress(old, key))}
          onResetProgress={() => setProgress([])}
          history={history}
          onHistory={setHistory}
          onJumpStep={() => {}}
          overlay={overlay}
          onOverlay={setOverlay}
          spoilerShield={true}
          revealedSpoilers={revealed}
          onRevealSpoiler={(id) =>
            setRevealed((old) => {
              const next = new Set(old)
              next.add(id)
              return next
            })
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
  title: 'Guide/CompanionPanel',
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const RoutePlanIdle: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo lang={storyLocale(globals)} initialTab="plan" />
  ),
}

export const RoutePlanActive: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo
      lang={storyLocale(globals)}
      initialTab="plan"
      initialTarget="misae_0140"
    />
  ),
}

export const GlobalSaveImported: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo
      lang={storyLocale(globals)}
      initialTab="progress"
      visitedCount={88}
      initialOrbs={13}
      initialProgress={['Master', '64HIT']}
      saveReport={GLOBAL_REPORT}
      minHeight={900}
    />
  ),
}

export const BlankGlobalSave: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo
      lang={storyLocale(globals)}
      initialTab="progress"
      visitedCount={0}
      initialOrbs={0}
      initialProgress={[]}
      saveReport={BLANK_GLOBAL_REPORT}
      minHeight={860}
    />
  ),
}

export const SlotSaveInspected: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo
      lang={storyLocale(globals)}
      initialTab="progress"
      visitedCount={12}
      initialOrbs={4}
      initialProgress={[]}
      saveReport={SLOT_REPORT}
      minHeight={840}
    />
  ),
}

export const InvalidSaveError: Story = {
  render: (_args, { globals }) => (
    <CompanionSheetDemo
      lang={storyLocale(globals)}
      initialTab="progress"
      visitedCount={5}
      initialOrbs={2}
      initialProgress={[]}
      saveError={true}
    />
  ),
}
