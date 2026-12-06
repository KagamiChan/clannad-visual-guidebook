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
        'drawer fixed right-0 top-[62px] bottom-0 z-[3] flex w-[min(376px,94vw)] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-canvas)] leading-[1.65] shadow-[-8px_0_24px_rgba(31,63,54,0.1)] min-[761px]:w-[min(365px,34vw)] max-[760px]:top-auto max-[760px]:max-h-[52dvh] max-[760px]:w-full max-[760px]:border-t-2 max-[760px]:border-l-0 max-[760px]:border-t-[#849881]',
        className,
      )}
      {...props}
    >
      <div className="sticky top-0 z-[2] flex items-center justify-end bg-[var(--bg-canvas)] px-4 pt-2.5">
        <Button
          variant="outline"
          size="icon"
          className="h-7 w-7 rounded-md p-0 text-muted-foreground hover:text-foreground"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </Button>
      </div>
      <div className="flex-1 overflow-auto px-[22px] pt-1 pb-8">{children}</div>
    </aside>
  )
}
