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
        enter: 'bg-[#e5f4ec] text-[#1e5c45] border-[#bfe2d0]',
        exit: 'bg-[#fce9ec] text-[#a32e42] border-[#f0c5cd]',
        untrigger: 'bg-[#eef2f5] text-[#4c6170] border-[#d3dde5]',
        note: 'bg-[#e7f3fa] text-[#1b5a80] border-[#bad8ea]',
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
