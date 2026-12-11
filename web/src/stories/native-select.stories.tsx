import type { Meta, StoryObj } from '@storybook/react-vite'
import { NativeSelect } from '@/components/ui/native-select'

const meta = {
  title: 'Primitives/NativeSelect',
  component: NativeSelect,
  args: {
    tone: 'surface',
    defaultValue: 'all',
    children: (
      <>
        <option value="all">All routes</option>
        <option value="nagisa">Nagisa</option>
        <option value="tomoyo">Tomoyo</option>
        <option value="fuuko">Fuuko</option>
      </>
    ),
  },
  argTypes: {
    tone: { control: 'select', options: ['surface', 'mast'] },
  },
} satisfies Meta<typeof NativeSelect>

export default meta
type Story = StoryObj<typeof meta>

export const Surface: Story = {}

export const Mast: Story = {
  args: { tone: 'mast' },
  render: (args) => (
    <div
      style={{
        display: 'inline-flex',
        background: 'var(--bg-mast)',
        border: '1px solid var(--border-soft)',
        borderRadius: 10,
        padding: 12,
      }}
    >
      <NativeSelect {...args} />
    </div>
  ),
}

export const Disabled: Story = {
  args: { disabled: true },
}
