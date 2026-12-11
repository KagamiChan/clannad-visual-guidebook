import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary: 'bg-secondary text-secondary-foreground border-border',
        outline: 'border-border text-foreground bg-card',
        enter: 'bg-[#e6f5ec] text-[#1f623f] border-[#c4e5d1]',
        exit: 'bg-[#fcebf0] text-[#a53352] border-[#f2c8d5]',
        untrigger: 'bg-[#eef3f7] text-[#4e6173] border-[#d6e0ea]',
        note: 'bg-[#eaf4fc] text-[#1f5c96] border-[#c2ddf4]',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { badgeVariants }
