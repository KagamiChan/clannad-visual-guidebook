import { cn } from '@/lib/utils'
import type { SteamMenu, SteamOutcome } from './data'
import { m, type Lang } from './i18n'

export function outcomeKind(choice: { outcome?: SteamOutcome | null }) {
  return choice.outcome?.kind ?? ''
}

function hasExtraScriptInfo(menu: SteamMenu): boolean {
  if (menu.note) return true
  if (menu.variants?.length) return true
  return menu.choices.some((choice) => {
    const kind = outcomeKind(choice)
    return Boolean(choice.extra) || kind === 'retry' || kind === 'conditional-retry'
  })
}

const tagBase =
  'menu-tag ml-1.5 inline-block rounded-full px-1.5 align-middle text-[0.66rem] font-medium'
const actionBtnClass =
  'rounded border border-[var(--border-soft)] bg-[var(--bg-surface)] px-[0.45rem] py-[0.2rem] text-[0.72rem] transition-colors hover:bg-[#ecefdf]'

export function GameMenu({
  menus,
  lang,
  onNavigate,
  onClose,
  onRetry,
  mode = 'current',
}: {
  menus: SteamMenu[]
  lang: Lang
  onNavigate: (nodeId: string) => void
  onClose: () => void
  onRetry: () => void
  mode?: 'current' | 'referenced'
}) {
  const current =
    mode === 'current'
      ? menus.filter((menu) => menu.role === 'live-choice' && hasExtraScriptInfo(menu))
      : []
  const historical =
    mode === 'current'
      ? menus.filter((menu) => menu.role !== 'live-choice' && hasExtraScriptInfo(menu))
      : []
  if (!menus.length || (mode === 'current' && !current.length && !historical.length)) return null

  function renderMenu(menu: SteamMenu, kindOfMenu: 'current' | 'historical' | 'referenced') {
    const currentMenu = kindOfMenu === 'current'
    const choices = [...menu.choices].sort((a, b) => a.index - b.index)
    return (
      <div className={cn('menu-block', kindOfMenu)} key={menu.scriptMenuId}>
        {menu.note && (
          <p className="menu-note my-1.5 text-[0.86rem] whitespace-pre-line text-[#4d5b47]">
            {menu.note}
          </p>
        )}
        <ol className="menu-choices mt-1.5 mb-0 grid list-none gap-[0.45rem] p-0">
          {choices.map((choice) => {
            const kind = outcomeKind(choice)
            const accessible = [
              choice.text,
              choice.extra ? m.ui_choice_extra({}, { locale: lang }) : '',
              kind === 'exit' ? m.ui_choice_exit({}, { locale: lang }) : '',
              kind === 'retry' ? m.ui_choice_retry({}, { locale: lang }) : '',
              kind === 'conditional-retry'
                ? m.ui_choice_conditional({}, { locale: lang })
                : '',
              choice.outcome?.text ?? '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li
                className={cn(
                  'menu-choice rounded-md border border-[#d2dcc9] bg-[#fbfdf6] px-[0.55rem] py-[0.45rem]',
                  choice.extra && 'extra border-dashed',
                )}
                key={choice.index}
                aria-label={accessible}
              >
                <div className="menu-choice-text font-semibold leading-[1.45]">
                  <b className="text-[0.78em] text-[#7a6a47]" aria-hidden="true">
                    {choice.index + 1}.
                  </b>{' '}
                  <span>{choice.text}</span>
                  {choice.extra && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'bg-[#edf2e4] text-[#4c6548]')}>
                        {m.ui_choice_extra({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'exit' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'exit bg-[#f5e2de] text-[#8f3138]')}>
                        {m.ui_choice_exit({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'retry' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'retry bg-[#e6edf8] text-[#325f9b]')}>
                        {m.ui_choice_retry({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'conditional-retry' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'retry bg-[#e6edf8] text-[#325f9b]')}>
                        {m.ui_choice_conditional({}, { locale: lang })}
                      </span>
                    </>
                  )}
                </div>
                {choice.outcome && (
                  <small className="mt-[0.12rem] block text-[0.72rem] text-[#6c7764]">
                    {choice.outcome.text}
                  </small>
                )}
                {currentMenu && (
                  <span className="menu-actions mt-1.5 flex flex-wrap items-center gap-1.5">
                    {choice.nodeId && (
                      <button
                        className={actionBtnClass}
                        onClick={() => onNavigate(choice.nodeId!)}
                      >
                        {m.ui_choice_target({}, { locale: lang })}
                      </button>
                    )}
                    {kind === 'retry' && (
                      <button className={actionBtnClass} onClick={onRetry}>
                        {m.ui_retry_menu({}, { locale: lang })}
                      </button>
                    )}
                    {kind === 'conditional-retry' && (
                      <button className={actionBtnClass} onClick={onRetry}>
                        {m.ui_conditional_retry({}, { locale: lang })}
                      </button>
                    )}
                    {kind === 'exit' && (
                      <button className={actionBtnClass} onClick={onClose}>
                        {m.ui_continue_chapter({}, { locale: lang })}
                      </button>
                    )}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
        {!!menu.variants?.length && (
          <details
            className="menu-variants mt-2.5 rounded-md border border-dashed border-[#c7d1bd] bg-[#f7faef] px-2.5 py-[0.45rem] text-[0.82rem]"
            open
          >
            <summary className="cursor-pointer font-semibold text-[#4c6548]">
              {m.ui_variants_title({}, { locale: lang })}
            </summary>
            <p className="my-1.5 text-[#5e6b57]">
              {menu.variantNote ?? m.ui_variant_reference({}, { locale: lang })}
            </p>
            <ul className="mt-1 mb-0 pl-4">
              {menu.variants.map((variant) => (
                <li className={variant.active ? 'active' : undefined} key={variant.id}>
                  <strong className={variant.active ? 'text-[#315638]' : undefined}>
                    {variant.partner}
                    {variant.active ? ' · ' + m.ui_variant_active({}, { locale: lang }) : ''}
                  </strong>
                  <ol className="mt-[0.15rem] mb-[0.45rem] pl-[1.1rem]">
                    {[...variant.choices]
                      .sort((a, b) => a.index - b.index)
                      .map((choice) => (
                        <li className="text-[#44503f]" key={choice.serial ?? choice.index}>
                          {choice.text}
                        </li>
                      ))}
                  </ol>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    )
  }

  if (mode === 'referenced') {
    return (
      <section
        className="game-menu referenced mt-5 rounded-md border border-dashed border-[#9d8bb5] bg-[#faf7ff] px-3 py-2.5"
        aria-label={m.ui_referenced_menu_title({}, { locale: lang })}
      >
        <h3 className="mb-1.5 flex flex-wrap items-baseline gap-1.5 text-[0.84rem] font-semibold tracking-[0.02em] text-[#5e4a7a]">
          {m.ui_referenced_menu_title({}, { locale: lang })}
        </h3>
        {menus.map((menu) => renderMenu(menu, 'referenced'))}
      </section>
    )
  }

  return (
    <>
      {current.length > 0 && (
        <details
          className="game-menu current mt-4 rounded-lg border border-[#d4dac9] bg-[#f8faf3] px-3 py-2"
          aria-label={m.ui_game_menu_title({}, { locale: lang })}
          open
        >
          <summary className="cursor-pointer text-[0.84rem] font-semibold tracking-[0.02em] text-[#3d5b44]">
            {m.ui_game_menu_title({}, { locale: lang })}
          </summary>
          <div className="mt-2">{current.map((menu) => renderMenu(menu, 'current'))}</div>
        </details>
      )}
      {historical.length > 0 && (
        <details className="game-menu historical mt-3.5 rounded-lg border border-[#e0d6bd] bg-[#fffaf0] px-3 py-2">
          <summary className="cursor-pointer text-[0.84rem] font-semibold text-[#6b5736]">
            {m.ui_historical_menu_title({}, { locale: lang })}
          </summary>
          <div className="mt-2">{historical.map((menu) => renderMenu(menu, 'historical'))}</div>
        </details>
      )}
    </>
  )
}
