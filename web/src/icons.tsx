import type { SVGProps } from 'react'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  size?: number
}

const baseProps = (size: number): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
})

/**
 * 8 special-event icons (active = duotone tinted fill + vivid stroke,
 * inactive = crisp muted monochrome outline via CSS).
 */
export function EventIcon({
  mark,
  active = true,
  size = 20,
  className = '',
  ...rest
}: IconProps & { mark: string; active?: boolean }) {
  const cls = `cvg-icon cvg-event-icon cvg-event-${mark.toLowerCase()} ${active ? 'is-active' : 'is-inactive'} ${className}`.trim()

  switch (mark) {
    case '64HIT':
      // Dynamic combo impact star + kick arc
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 3.2l2.1 4.6 5 .5-3.7 3.4 1.1 4.9L12 14.1l-4.5 2.5 1.1-4.9-3.7-3.4 5-.5L12 3.2z"
          />
          <path
            className="ico-stroke"
            d="M12 3.2l2.1 4.6 5 .5-3.7 3.4 1.1 4.9L12 14.1l-4.5 2.5 1.1-4.9-3.7-3.4 5-.5L12 3.2z"
          />
          <path className="ico-stroke" d="M5.5 20.5c2.2-1.1 4.4-1.6 6.5-1.6s4.3.5 6.5 1.6" />
        </svg>
      )

    case 'Spell':
      // Yukine's charm: 10-yen coin circle + four-point spell sparkle
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="11" cy="13" r="7" />
          <circle className="ico-stroke" cx="11" cy="13" r="7" />
          <path className="ico-stroke" d="M11 9.4l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1 1-2.6z" />
          <path className="ico-stroke" d="M18.5 3.5v3M17 5h3" />
        </svg>
      )

    case 'Basketball':
      // Crisp geometric basketball
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="8.5" />
          <circle className="ico-stroke" cx="12" cy="12" r="8.5" />
          <path className="ico-stroke" d="M3.6 12h16.8M12 3.6v16.8" />
          <path className="ico-stroke" d="M6.3 5.8c2.2 1.8 3.2 4 3.2 6.2s-1 4.4-3.2 6.2" />
          <path className="ico-stroke" d="M17.7 5.8c-2.2 1.8-3.2 4-3.2 6.2s1 4.4 3.2 6.2" />
        </svg>
      )

    case 'FakeGF':
      // Interlocked twin hearts
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 19.6s-6.8-4.2-6.8-9.2a4.1 4.1 0 0 1 6.8-3.1 4.1 4.1 0 0 1 6.8 3.1c0 5-6.8 9.2-6.8 9.2z"
          />
          <path
            className="ico-stroke"
            d="M12 19.6s-6.8-4.2-6.8-9.2a4.1 4.1 0 0 1 6.8-3.1 4.1 4.1 0 0 1 6.8 3.1c0 5-6.8 9.2-6.8 9.2z"
          />
          <path className="ico-stroke" d="M9.5 10.8c.5-.8 1.5-1.2 2.5-.6" />
        </svg>
      )

    case 'Master':
      // Fuuko's iconic carved wooden starfish
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 2.8c.7 0 1.4 3.6 2.1 5.1 1.5.4 5.3.5 5.6 1.2.3.7-2.6 3.1-3.6 4.4.4 1.6 1.5 5.2.9 5.7-.6.5-3.9-1.5-5-2.1-1.1.6-4.4 2.6-5 2.1-.6-.5.5-4.1.9-5.7-1-1.3-3.9-3.7-3.6-4.4.3-.7 4.1-.8 5.6-1.2.7-1.5 1.4-5.1 2.1-5.1z"
          />
          <path
            className="ico-stroke"
            d="M12 2.8c.7 0 1.4 3.6 2.1 5.1 1.5.4 5.3.5 5.6 1.2.3.7-2.6 3.1-3.6 4.4.4 1.6 1.5 5.2.9 5.7-.6.5-3.9-1.5-5-2.1-1.1.6-4.4 2.6-5 2.1-.6-.5.5-4.1.9-5.7-1-1.3-3.9-3.7-3.6-4.4.3-.7 4.1-.8 5.6-1.2.7-1.5 1.4-5.1 2.1-5.1z"
          />
          <circle className="ico-stroke" cx="12" cy="12.2" r="1.2" />
        </svg>
      )

    case 'Impression':
      // Kotomi's violin / musical-heart affinity
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path className="ico-fill" d="M9 17.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z" />
          <path className="ico-fill" d="M19.5 15.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z" />
          <path className="ico-stroke" d="M9 17.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z" />
          <path className="ico-stroke" d="M19.5 15.5a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z" />
          <path className="ico-stroke" d="M9 17.5V6.2l10.5-2.2v11.5" />
          <path className="ico-stroke" d="M9 9.8l10.5-2.2" />
        </svg>
      )

    case 'Baseball':
      // Baseball with stitched seams
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="8.5" />
          <circle className="ico-stroke" cx="12" cy="12" r="8.5" />
          <path className="ico-stroke" d="M7.2 5.4c2.1 2.1 2.1 11.1 0 13.2" />
          <path className="ico-stroke" d="M16.8 5.4c-2.1 2.1-2.1 11.1 0 13.2" />
          <path className="ico-stroke" d="M8.5 9h1.4M8.8 12h1.4M8.5 15h1.4M14.1 9h1.4M13.8 12h1.4M14.1 15h1.4" />
        </svg>
      )

    case 'Graduation':
      // After Story graduation: five-petal sakura + glowing orb core
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 4.2c1.7 0 2.8 1.5 2.4 3.2 1.6-.6 3.5.3 3.8 2 .3 1.6-.9 3.1-2.5 3.3 1.1 1.4.8 3.4-.7 4.4-1.4.9-3.3.3-4-1.2-.7 1.5-2.6 2.1-4 1.2-1.5-1-1.8-3-.7-4.4-1.6-.2-2.8-1.7-2.5-3.3.3-1.7 2.2-2.6 3.8-2-.4-1.7.7-3.2 2.4-3.2z"
          />
          <path
            className="ico-stroke"
            d="M12 4.2c1.7 0 2.8 1.5 2.4 3.2 1.6-.6 3.5.3 3.8 2 .3 1.6-.9 3.1-2.5 3.3 1.1 1.4.8 3.4-.7 4.4-1.4.9-3.3.3-4-1.2-.7 1.5-2.6 2.1-4 1.2-1.5-1-1.8-3-.7-4.4-1.6-.2-2.8-1.7-2.5-3.3.3-1.7 2.2-2.6 3.8-2-.4-1.7.7-3.2 2.4-3.2z"
          />
          <circle className="ico-stroke" cx="12" cy="11.8" r="1.8" />
        </svg>
      )

    default:
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="7" />
          <circle className="ico-stroke" cx="12" cy="12" r="7" />
        </svg>
      )
  }
}

/**
 * 13 dedicated route emblem icons with cohesive duotone geometry and
 * subtle character-inspired accents harmonized with the rapeseed palette.
 */
export function RouteIcon({
  routeId,
  size = 20,
  className = '',
  ...rest
}: IconProps & { routeId: string }) {
  const cls = `cvg-icon cvg-route-icon cvg-route-${routeId} ${className}`.trim()

  switch (routeId) {
    case 'public':
      // Hikarizaka cherry-blossom hill path
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path className="ico-fill" d="M3 18.5c4.5-4.5 9-6.5 18-7v7H3z" />
          <path className="ico-stroke" d="M3 18.5c4.5-4.5 9-6.5 18-7" />
          <path className="ico-stroke" d="M12 12.2c-.8-1.5.2-3.5 2-4 .5 1.8-.3 3.5-2 4z" />
          <path className="ico-stroke" d="M7.5 9.2c-1-1.2-.6-3 .8-3.8.8 1.5.5 3.1-.8 3.8z" />
        </svg>
      )

    case 'misae':
      // Dormitory cat silhouette
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M5.5 10.5L6.8 5.2l3.4 2.7a7 7 0 0 1 3.6 0l3.4-2.7 1.3 5.3a6.5 6.5 0 0 1-13 0z"
          />
          <path
            className="ico-stroke"
            d="M5.5 10.5L6.8 5.2l3.4 2.7a7 7 0 0 1 3.6 0l3.4-2.7 1.3 5.3a6.5 6.5 0 0 1-13 0z"
          />
          <path className="ico-stroke" d="M9.6 12.2h.1M14.3 12.2h.1M11 14.6l1 .8 1-.8" />
        </svg>
      )

    case 'tomoyo':
      // Crisp sakura crest
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 3.8c1.9 1.6 2.8 3.5 2.2 5.3 1.9-.6 4 .3 5 2.1-1.9 1.6-3.9 2.2-5.6 1.5 1 1.7.7 4-.9 5.5-2-1.1-3.1-2.9-3-4.7-1.6 1.2-4 1.3-5.7-.1.9-2 2.5-3.4 4.3-3.6-.8-1.8-.2-4.1 1.5-5.5.8-.7 1.5-.9 2.2-.5z"
          />
          <path
            className="ico-stroke"
            d="M12 4.2l1.2 4.2 4.3-.4-3 3.2 2.4 3.6-4.2-1.1-1.9 3.9-1.1-4.2-4.2.5 3.1-3.1-2.3-3.6 4.2 1.1L12 4.2z"
          />
          <circle className="ico-stroke" cx="12" cy="11.8" r="1.4" />
        </svg>
      )

    case 'yukine':
      // Reference room teacup with gentle steam
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path className="ico-fill" d="M5 11h10.5v3.5a4.5 4.5 0 0 1-4.5 4.5H9.5A4.5 4.5 0 0 1 5 14.5V11z" />
          <path className="ico-stroke" d="M5 11h10.5v3.5a4.5 4.5 0 0 1-4.5 4.5H9.5A4.5 4.5 0 0 1 5 14.5V11z" />
          <path className="ico-stroke" d="M15.5 12h1.7a2 2 0 0 1 0 4h-1.7" />
          <path className="ico-stroke" d="M8.5 8c0-1.1.8-1.5.8-2.6M12 8c0-1.1.8-1.5.8-2.6" />
        </svg>
      )

    case 'fujibayashi':
      // Twin hair ribbons (Kyou & Ryou)
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 11.5L5.2 7.5a2.6 2.6 0 0 0 0 8L12 11.5zm0 0l6.8-4a2.6 2.6 0 0 1 0 8L12 11.5z"
          />
          <path
            className="ico-stroke"
            d="M12 11.5L5.2 7.5a2.6 2.6 0 0 0 0 8L12 11.5zm0 0l6.8-4a2.6 2.6 0 0 1 0 8L12 11.5z"
          />
          <path className="ico-stroke" d="M10.8 12.6L8.2 19M13.2 12.6L15.8 19" />
          <circle className="ico-stroke" cx="12" cy="11.5" r="1.4" />
        </svg>
      )

    case 'kappei':
      // Blooming lily / leaf emblem
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path className="ico-fill" d="M12 4.5c3.2 2.4 4.8 5.2 4.8 8.3A4.8 4.8 0 0 1 12 17.6a4.8 4.8 0 0 1-4.8-4.8c0-3.1 1.6-5.9 4.8-8.3z" />
          <path className="ico-stroke" d="M12 4.5c3.2 2.4 4.8 5.2 4.8 8.3A4.8 4.8 0 0 1 12 17.6a4.8 4.8 0 0 1-4.8-4.8c0-3.1 1.6-5.9 4.8-8.3z" />
          <path className="ico-stroke" d="M12 11.5v8.5M12 16l3.5-2.5M12 16l-3.5-2.5" />
        </svg>
      )

    case 'sunohara':
      // Soccer ball emblem
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="8.2" />
          <circle className="ico-stroke" cx="12" cy="12" r="8.2" />
          <polygon className="ico-stroke" points="12,8.4 15.2,10.7 14,14.4 10,14.4 8.8,10.7" />
          <path className="ico-stroke" d="M12 8.4V4M15.2 10.7l4.1-1.3M14 14.4l2.5 3.6M10 14.4L7.5 18M8.8 10.7L4.7 9.4" />
        </svg>
      )

    case 'kotomi':
      // Violin silhouette
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M15.2 4.2l4.6 4.6-2.2 2.2a3.3 3.3 0 0 1-4.2 4.2l-1.5 1.5a3.7 3.7 0 0 1-5.2-5.2l1.5-1.5a3.3 3.3 0 0 1 4.2-4.2l2.8-1.6z"
          />
          <path className="ico-stroke" d="M17.5 3.8l2.7 2.7M18.8 5.2l-4.5 4.5" />
          <path
            className="ico-stroke"
            d="M14.3 9.7c1.6 1.6 1.2 4.1-.6 5.1-.8.4-1.2 1.1-1.5 2a3.7 3.7 0 0 1-5.2 1.4 3.7 3.7 0 0 1-1.2-5.3c.9-.3 1.6-.7 2-1.5 1-1.8 3.5-2.2 5.1-.6z"
          />
          <path className="ico-stroke" d="M8.5 15.5l2-2" />
        </svg>
      )

    case 'fuuko':
      // Starfish emblem
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M12 3l2.3 5.2 5.7.5-4.3 3.8 1.3 5.6L12 15.1 7 18.1l1.3-5.6L4 8.7l5.7-.5L12 3z"
          />
          <path
            className="ico-stroke"
            d="M12 3l2.3 5.2 5.7.5-4.3 3.8 1.3 5.6L12 15.1 7 18.1l1.3-5.6L4 8.7l5.7-.5L12 3z"
          />
        </svg>
      )

    case 'nagisa':
      // Iconic smiling Dango
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path
            className="ico-fill"
            d="M4.2 14.5c0-4.4 3.5-7.8 7.8-7.8s7.8 3.4 7.8 7.8c0 2.5-1.8 4-7.8 4s-7.8-1.5-7.8-4z"
          />
          <path
            className="ico-stroke"
            d="M4.2 14.5c0-4.4 3.5-7.8 7.8-7.8s7.8 3.4 7.8 7.8c0 2.5-1.8 4-7.8 4s-7.8-1.5-7.8-4z"
          />
          <path className="ico-stroke" d="M9.6 12.2v1.6M14.4 12.2v1.6" />
        </svg>
      )

    case 'gunfight':
      // Crosshair / baseball diamond
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="6.5" />
          <circle className="ico-stroke" cx="12" cy="12" r="6.5" />
          <circle className="ico-stroke" cx="12" cy="12" r="2" />
          <path className="ico-stroke" d="M12 3v3M12 18v3M3 12h3M18 12h3" />
        </svg>
      )

    case 'events':
      // Dedicated Special Events four-point starburst
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <path className="ico-fill" d="M11 3.5l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2 2-5.5z" />
          <path className="ico-stroke" d="M11 3.5l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2 2-5.5z" />
          <path className="ico-stroke" d="M18.2 15.8v3.2M16.6 17.4h3.2" />
        </svg>
      )

    case 'after-story':
      // Dedicated After Story glowing Light Orb over rapeseed horizon
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="10.2" r="4.8" />
          <circle className="ico-stroke" cx="12" cy="10.2" r="4.8" />
          <path className="ico-stroke" d="M12 2.8v1.2M18.4 6.2l-1 .7M5.6 6.2l1 .7" />
          <path className="ico-stroke" d="M4.5 18.8c2.4-1.5 4.9-2.2 7.5-2.2s5.1.7 7.5 2.2" />
        </svg>
      )

    default:
      return (
        <svg {...baseProps(size)} className={cls} {...rest}>
          <circle className="ico-fill" cx="12" cy="12" r="7" />
          <circle className="ico-stroke" cx="12" cy="12" r="7" />
        </svg>
      )
  }
}
