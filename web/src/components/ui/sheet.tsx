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
  const sheet = React.useRef<HTMLElement>(null)
  React.useLayoutEffect(() => {
    const opener = document.activeElement
    const element = sheet.current!
    element.focus({ preventScroll: true })
    return () => {
      if (opener instanceof HTMLElement && element.contains(document.activeElement)) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])
  return (
    <aside ref={sheet} tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      className={cn(
        'drawer fixed right-0 top-[56px] bottom-0 z-[10] flex w-[min(384px,94vw)] flex-col border-l border-[var(--border-soft)] bg-white/98 leading-[1.65] shadow-[-10px_0_32px_rgba(27,43,58,0.09)] backdrop-blur-md min-[761px]:w-[min(372px,34vw)] guide-mobile:top-auto guide-mobile:max-h-[58dvh] guide-mobile:w-full guide-mobile:rounded-t-2xl guide-mobile:border-t guide-mobile:border-l-0 guide-mobile:border-t-[var(--border-strong)] guide-mobile:shadow-[0_-10px_30px_rgba(27,43,58,0.14)]',
        className,
      )}
      {...props}
    >
      <div className="hidden justify-center pt-2 pb-0.5 guide-mobile:flex" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-[#c5d3e0]" />
      </div>
      <SheetHeader label={label} closeLabel={closeLabel} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-5 [&:not(:has(>.companion-panel))]:pt-3 pb-8 guide-mobile:px-3">{children}</div>
    </aside>
  )
}

function SheetHeader({ label, closeLabel, onClose }: SideSheetProps) {
  return (
    <header className="sticky top-0 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-white px-4 py-2">
      <h2 className="text-base font-semibold text-[var(--accent-sky-deep)]">{label}</h2>
      <Button
        variant="outline"
        size="icon"
        className="close shrink-0 h-7 w-7 rounded-lg bg-white/95 p-0 text-muted-foreground shadow-xs hover:text-foreground"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
    </header>
  )
}
