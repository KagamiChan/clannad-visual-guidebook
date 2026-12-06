import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface NativeSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  wrapperClassName?: string
  tone?: 'surface' | 'mast'
}

export function NativeSelect({
  className,
  wrapperClassName,
  tone = 'surface',
  children,
  ...props
}: NativeSelectProps) {
  return (
    <span className={cn('relative inline-flex items-center', wrapperClassName)}>
      <select
        className={cn(
          'appearance-none rounded-md border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
          tone === 'mast'
            ? 'h-9 border-[#698577] bg-[#335749] py-1 pl-2.5 pr-7 text-[#fffdf2] hover:bg-[#3b5f52]'
            : 'h-8 border-border bg-card py-1 pl-2.5 pr-7 text-xs text-foreground shadow-xs hover:bg-muted',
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
          tone === 'mast' ? 'text-[#d2ddcc]' : 'text-muted-foreground',
        )}
      />
    </span>
  )
}
