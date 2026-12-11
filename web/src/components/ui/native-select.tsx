import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface NativeSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  wrapperClassName?: string
  tone?: 'surface' | 'mast'
  size?: 'default' | 'sm'
}

export function NativeSelect({
  className,
  wrapperClassName,
  tone = 'surface',
  size,
  children,
  ...props
}: NativeSelectProps) {
  const resolvedSize = size ?? (tone === 'mast' ? 'default' : 'sm')
  return (
    <span className={cn('relative inline-flex items-center', wrapperClassName)}>
      <select
        className={cn(
          'appearance-none rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          resolvedSize === 'default' ? 'h-9 py-1 pl-2.5 pr-7 text-sm' : 'h-8 py-1 pl-2.5 pr-7 text-xs',
          tone === 'mast'
            ? 'border-border/90 bg-secondary/70 text-foreground hover:border-[var(--border-strong)] hover:bg-muted'
            : 'border-border bg-card text-foreground shadow-2xs hover:border-[var(--border-strong)] hover:bg-muted/50',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={13}
        strokeWidth={2}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-2 top-1/2 -translate-y-1/2',
          'text-muted-foreground',
        )}
      />
    </span>
  )
}
