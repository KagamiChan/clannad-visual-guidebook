import { useId } from 'react'
import { cn } from '@/lib/utils'

/**
 * Delicate vector Light Orb (光の玉) emblem inspired by CLANNAD's iconic
 * floating orbs of light.
 */
export function LightOrbMark({
  size = 22,
  className,
}: {
  size?: number
  className?: string
}) {
  const id = useId().replace(/:/g, '')
  const haloId = `orb-halo-${id}`
  const coreId = `orb-core-${id}`

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde69a" stopOpacity="0.95" />
          <stop offset="48%" stopColor="#f3be4f" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#f3be4f" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={coreId} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#fff4cf" />
          <stop offset="100%" stopColor="#e8a735" />
        </radialGradient>
      </defs>
      <circle cx="14" cy="14" r="13" fill={`url(#${haloId})`} />
      <circle
        cx="14"
        cy="14"
        r="6.2"
        fill={`url(#${coreId})`}
        stroke="#d89727"
        strokeOpacity="0.45"
        strokeWidth="0.75"
      />
      <circle cx="12.1" cy="11.9" r="1.7" fill="#ffffff" fillOpacity="0.92" />
    </svg>
  )
}

/**
 * Geometric light uppercase CLANNAD wordmark paired with a subtle Light Orb.
 */
export function BrandWordmark({
  subtitle,
  compact = false,
  className,
}: {
  subtitle?: string
  compact?: boolean
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-2 max-[380px]:gap-1.5', className)}>
      <LightOrbMark size={compact ? 18 : 22} />
      <span
        className={cn(
          'font-sans font-light uppercase text-[var(--ink-primary)] select-none',
          compact
            ? 'text-[1.04rem] tracking-[0.2em] max-[380px]:text-[0.94rem] max-[380px]:tracking-[0.13em]'
            : 'text-[1.18rem] tracking-[0.28em]',
        )}
      >
        CLANNAD
      </span>
      {subtitle && (
        <span className="hidden items-center gap-2 text-[0.75rem] font-normal tracking-[0.06em] text-[var(--ink-muted)] sm:inline-flex">
          <span className="h-3.5 w-px bg-[var(--border-strong)]/70" aria-hidden="true" />
          <span>{subtitle}</span>
        </span>
      )}
    </span>
  )
}
