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
        'drawer fixed right-0 top-[56px] bottom-0 z-[10] flex w-[min(384px,94vw)] flex-col border-l border-[var(--border-soft)] bg-white/98 leading-[1.65] shadow-[-10px_0_32px_rgba(27,43,58,0.09)] backdrop-blur-md min-[761px]:w-[min(372px,34vw)] max-[760px]:top-auto max-[760px]:max-h-[58dvh] max-[760px]:w-full max-[760px]:rounded-t-2xl max-[760px]:border-t max-[760px]:border-l-0 max-[760px]:border-t-[var(--border-strong)] max-[760px]:shadow-[0_-10px_30px_rgba(27,43,58,0.14)]',
        className,
      )}
      {...props}
    >
      <div className="hidden justify-center pt-2 pb-0.5 max-[760px]:flex" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-[#c5d3e0]" />
      </div>
      <Button
        variant="outline"
        size="icon"
        className="close absolute top-3 right-3.5 z-[2] h-7 w-7 rounded-lg bg-white/95 p-0 text-muted-foreground shadow-xs hover:text-foreground"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
      <div className="flex-1 overflow-auto px-5 pt-4 pb-8 max-[760px]:pt-2">{children}</div>
    </aside>
  )
}
