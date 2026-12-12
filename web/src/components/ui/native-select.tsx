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
          'appearance-none rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          resolvedSize === 'default'
            ? 'h-8 py-1 pl-2.5 pr-7 text-[0.82rem]'
            : 'h-8 py-1 pl-2.5 pr-7 text-xs',
          tone === 'mast'
            ? 'border-[var(--border-soft)] bg-white/85 text-[var(--ink-primary)] shadow-[0_1px_2px_rgba(27,43,58,0.04)] hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]/70'
            : 'border-border bg-card text-foreground shadow-xs hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]/50',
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
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground max-[430px]:right-1.5"
      />
    </span>
  )
}
