import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

const meta = {
  title: 'Primitives/Dialog',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function DialogDemo({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open dialog</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel="Close dialog">
          <DialogHeader>
            <DialogTitle>Chart guide</DialogTitle>
          </DialogHeader>
          <div style={{ padding: 24, display: 'grid', gap: 12 }}>
            <DialogDescription>
              Dialogs render in a portal with a labelled close button and a focus trap.
            </DialogDescription>
            <p style={{ margin: 0 }}>
              This is the real shadcn/ui wrapper around Radix Dialog used by the guide overlay.
            </p>
            <div>
              <Button variant="default" onClick={() => setOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export const Closed: Story = {
  render: () => <DialogDemo />,
}

export const Open: Story = {
  render: () => <DialogDemo initialOpen />,
}
