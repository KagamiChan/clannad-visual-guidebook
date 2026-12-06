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
        'drawer fixed right-0 top-[62px] bottom-0 z-[10] flex w-[min(376px,94vw)] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-canvas)] leading-[1.65] shadow-[-8px_0_24px_rgba(31,63,54,0.1)] min-[761px]:w-[min(365px,34vw)] max-[760px]:top-auto max-[760px]:max-h-[56dvh] max-[760px]:w-full max-[760px]:rounded-t-2xl max-[760px]:border-t-2 max-[760px]:border-l-0 max-[760px]:border-t-[#849881] max-[760px]:shadow-[0_-8px_24px_rgba(31,63,54,0.14)]',
        className,
      )}
      {...props}
    >
      <div className="hidden justify-center pt-2 pb-0.5 max-[760px]:flex" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-[#b8c4b4]" />
      </div>
      <Button
        variant="outline"
        size="icon"
        className="close absolute top-3 right-3.5 z-[2] h-7 w-7 rounded-md bg-[var(--bg-surface)]/95 p-0 text-muted-foreground shadow-xs hover:text-foreground"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
      <div className="flex-1 overflow-auto px-[22px] pt-3.5 pb-7 max-[760px]:pt-2">{children}</div>
    </aside>
  )
}
