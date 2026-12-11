import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border border-primary shadow-xs hover:bg-[var(--accent-sky-deep)]',
        secondary:
          'bg-secondary text-secondary-foreground border border-border hover:bg-[var(--accent-sky-soft)] hover:border-[var(--accent-sky-border)]',
        outline:
          'bg-card text-foreground border border-border shadow-xs hover:bg-[var(--accent-sky-soft)]/70 hover:border-[var(--accent-sky-border)]',
        ghost: 'border-0 bg-transparent text-foreground hover:bg-muted',
        mast: 'bg-white/85 text-[var(--ink-primary)] border border-[var(--border-soft)] shadow-[0_1px_2px_rgba(27,43,58,0.04)] hover:bg-[var(--accent-sky-soft)] hover:border-[var(--accent-sky-border)] hover:text-[var(--accent-sky-deep)]',
        link: 'border-0 bg-transparent text-primary underline-offset-4 hover:underline p-0',
      },
      size: {
        default: 'h-9 px-3.5 py-1.5',
        sm: 'h-8 px-2.5 text-xs',
        xs: 'h-7 px-2 text-xs',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { buttonVariants }
