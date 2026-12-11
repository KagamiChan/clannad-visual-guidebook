import type { Meta, StoryObj } from '@storybook/react-vite'
import { BookOpen, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'

const meta = {
  title: 'Primitives/Button',
  component: Button,
  args: {
    children: 'Open guide',
    variant: 'outline',
    size: 'default',
  },
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'secondary', 'outline', 'ghost', 'mast', 'link'],
    },
    size: { control: 'select', options: ['default', 'sm', 'xs', 'icon'] },
  },
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const Playground: Story = {}

export const Variants: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      {(['default', 'secondary', 'outline', 'ghost', 'link'] as const).map((variant) => (
        <Button key={variant} variant={variant}>
          {variant}
        </Button>
      ))}
      <div
        style={{
          padding: '8px 12px',
          borderRadius: 10,
          border: '1px solid var(--border-soft)',
          background: 'var(--bg-mast)',
          display: 'inline-flex',
          alignItems: 'center',
        }}
      >
        <Button variant="mast">mast</Button>
      </div>
    </div>
  ),
}

export const SizesAndIcons: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <Button size="xs">Extra small</Button>
      <Button size="sm">Small</Button>
      <Button>Default</Button>
      <Button size="icon" aria-label="Guide">
        <BookOpen size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
      <Button variant="secondary">
        <ListChecks size={15} strokeWidth={2} aria-hidden="true" />
        Progress
      </Button>
      <Button disabled>Disabled</Button>
    </div>
  ),
}
