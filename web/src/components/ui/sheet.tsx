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
        'drawer',
        className,
      )}
      {...props}
    >
      <Button
        variant="outline"
        size="icon"
        className="close h-8 w-8 rounded-md p-0"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
      {children}
    </aside>
  )
}
