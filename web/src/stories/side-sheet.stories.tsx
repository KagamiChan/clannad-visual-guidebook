import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@/components/ui/button'
import { SideSheet } from '@/components/ui/sheet'

const meta = {
  title: 'Primitives/SideSheet',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function SheetDemo({ initialOpen = true }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen)
  return (
    <div
      style={{
        position: 'relative',
        minHeight: 460,
        overflow: 'hidden',
        border: '1px solid var(--border-soft)',
        borderRadius: 12,
        background: 'var(--bg-canvas)',
      }}
    >
      <div style={{ padding: 24, display: 'flex', gap: 10 }}>
        <Button onClick={() => setOpen(true)}>Open side sheet</Button>
      </div>
      {open && (
        <SideSheet
          label="Node details"
          closeLabel="Close details"
          onClose={() => setOpen(false)}
          style={{ position: 'absolute', inset: '0 0 0 auto', height: '100%' }}
        >
          <small>April 21</small>
          <h2>Ask Kyou to come along</h2>
          <p>Non-modal reader panel used for node details and progress.</p>
          <label className="check">
            <input type="checkbox" defaultChecked /> Mark as walked
          </label>
        </SideSheet>
      )}
    </div>
  )
}

export const Default: Story = {
  render: () => <SheetDemo />,
}

export const Closed: Story = {
  render: () => <SheetDemo initialOpen={false} />,
}
