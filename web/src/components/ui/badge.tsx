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
        enter: 'bg-[#e3f0df] text-[#275833]',
        exit: 'bg-[#f8e3e1] text-[#a02c35]',
        untrigger: 'bg-[#ebede6] text-[#526058] border-[#d6dad0]',
        note: 'bg-[#e6f0f8] text-[#265886] border-[#bfd4e6]',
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
