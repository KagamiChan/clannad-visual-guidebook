import * as React from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export interface SideSheetProps extends React.HTMLAttributes<HTMLElement> {
  label: string
  closeLabel: string
  onClose: () => void
}

/**
 * SSR-friendly non-modal side sheet docked to the right edge so readers can
 * inspect node details or progress while still panning and clicking the chart.
 */
export function SideSheet({
  label,
  closeLabel,
  onClose,
  className,
  children,
  ...props
}: SideSheetProps) {
  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={label}
      className={cn(
        'drawer relative z-[10] flex min-h-0 max-h-[52dvh] flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card leading-relaxed shadow-[0_-8px_28px_rgba(20,44,62,0.12)] min-[960px]:fixed min-[960px]:top-[var(--mast-height)] min-[960px]:right-0 min-[960px]:bottom-0 min-[960px]:w-[var(--drawer-width)] min-[960px]:max-h-none min-[960px]:rounded-none min-[960px]:border-t-0 min-[960px]:border-l min-[960px]:shadow-[-8px_0_28px_rgba(20,44,62,0.08)]',
        className,
      )}
      {...props}
    >
      <Button
        variant="outline"
        size="icon"
        className="close absolute top-3 right-3.5 z-[2] h-9 w-9 rounded-full bg-card p-0 text-muted-foreground hover:text-foreground"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] min-[960px]:px-6 min-[960px]:pt-5">{children}</div>
    </aside>
  )
}
