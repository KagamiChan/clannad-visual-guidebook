import type { Meta, StoryObj } from '@storybook/react-vite'
import { BrandWordmark, LightOrbMark } from '../brand'
import { EventIcon, RouteIcon } from '../icons'
import { coreValue, routeLabel } from '../i18n'
import { manifest } from '../manifest'
import { storyLocale } from './story-locale'

const meta = {
  title: 'Foundations/Icons',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const routeIds = manifest.routes.map((route) => route.id)
const eventMarks = manifest.assets?.eventMarks ?? []

const cellStyle = {
  display: 'grid',
  justifyItems: 'center',
  gap: 6,
  padding: '10px 6px',
  minWidth: 92,
  border: '1px solid var(--border-soft)',
  borderRadius: 9,
  background: 'var(--bg-surface)',
  fontSize: 12,
} as const

export const RouteIcons: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
          {routeIds.length} route emblems from the live manifest.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {routeIds.map((routeId) => (
            <div key={routeId} style={cellStyle}>
              <RouteIcon routeId={routeId} size={32} />
              <span>{routeLabel(lang, routeId)}</span>
              <code style={{ fontSize: 10, color: 'var(--ink-muted)' }}>{routeId}</code>
            </div>
          ))}
        </div>
      </div>
    )
  },
}

export const EventIcons: Story = {
  render: (_args, { globals }) => {
    const lang = storyLocale(globals)
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
          Active and inactive states for every special-event mark.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {eventMarks.map((mark) => (
            <div key={mark} style={{ ...cellStyle, gridTemplateColumns: 'auto auto' }}>
              <EventIcon mark={mark} active size={28} />
              <EventIcon mark={mark} active={false} size={28} />
              <span style={{ gridColumn: '1 / -1' }}>
                {coreValue(lang, 'event.' + mark + '.label', mark)}
              </span>
              <code style={{ gridColumn: '1 / -1', fontSize: 10, color: 'var(--ink-muted)' }}>
                {mark}
              </code>
            </div>
          ))}
        </div>
      </div>
    )
  },
}

export const BrandIdentity: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <LightOrbMark size={18} />
        <LightOrbMark size={24} />
        <LightOrbMark size={32} />
      </div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 20,
          alignItems: 'center',
          padding: 16,
          borderRadius: 12,
          border: '1px solid var(--border-soft)',
          background: 'var(--bg-surface)',
        }}
      >
        <BrandWordmark />
        <BrandWordmark subtitle="Guidebook" />
        <BrandWordmark compact />
      </div>
    </div>
  ),
}
