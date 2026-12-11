import { cn } from '@/lib/utils'
import type { SteamMenu, SteamOutcome } from './data'
import { m, type Lang } from './i18n'
import { menuHasVisibleDetails } from './localize-guide'

export function outcomeKind(choice: { outcome?: SteamOutcome | null }) {
  return choice.outcome?.kind ?? ''
}

const tagBase =
  'menu-tag ml-1.5 inline-block rounded-full px-1.5 align-middle text-[0.66rem] font-medium'
const actionBtnClass =
  'rounded-md border border-[var(--border-soft)] bg-white px-2 py-0.5 text-[0.72rem] text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]'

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
      ? menus.filter((menu) => menu.role === 'live-choice' && menuHasVisibleDetails(menu))
      : []
  const historical =
    mode === 'current'
      ? menus.filter((menu) => menu.role !== 'live-choice' && menuHasVisibleDetails(menu))
      : []
  if (!menus.length || (mode === 'current' && !current.length && !historical.length)) return null

  function renderMenu(menu: SteamMenu, kindOfMenu: 'current' | 'historical' | 'referenced') {
    const currentMenu = kindOfMenu === 'current'
    const choices = [...menu.choices].sort((a, b) => a.index - b.index)
    return (
      <div className={cn('menu-block', kindOfMenu)} key={menu.scriptMenuId}>
        {menu.prompt && (
          <p className="menu-prompt my-2 border-l-2 border-[var(--accent-sky-border)] pl-3 text-sm leading-relaxed text-[var(--ink-primary)]">
            {menu.prompt}
          </p>
        )}
        {menu.note && (
          <p className="menu-note my-1.5 text-[0.86rem] whitespace-pre-line text-[var(--ink-secondary)]">
            {menu.note}
          </p>
        )}
        <ol className="menu-choices mt-1.5 mb-0 grid list-none gap-2 p-0">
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
                  'menu-choice rounded-lg border border-[var(--border-soft)] bg-white px-2.5 py-2',
                  choice.extra && 'extra border-dashed',
                )}
                key={choice.index}
                aria-label={accessible}
              >
                <div className="menu-choice-text font-semibold leading-[1.45] text-[var(--ink-primary)]">
                  <b className="text-[0.78em] text-[var(--accent-gold)]" aria-hidden="true">
                    {choice.index + 1}.
                  </b>{' '}
                  <span>{choice.text}</span>
                  {choice.extra && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'bg-[#eef3f8] text-[var(--ink-muted)]')}>
                        {m.ui_choice_extra({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'exit' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'exit bg-[#fcebf0] text-[#a53352]')}>
                        {m.ui_choice_exit({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'retry' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'retry bg-[#eaf4fc] text-[#1f5c96]')}>
                        {m.ui_choice_retry({}, { locale: lang })}
                      </span>
                    </>
                  )}
                  {kind === 'conditional-retry' && (
                    <>
                      {' '}
                      <span className={cn(tagBase, 'retry bg-[#eaf4fc] text-[#1f5c96]')}>
                        {m.ui_choice_conditional({}, { locale: lang })}
                      </span>
                    </>
                  )}
                </div>
                {choice.outcome && (
                  <small className="mt-0.5 block text-[0.72rem] text-muted-foreground">
                    {choice.outcome.text}
                  </small>
                )}
                {(choice.nodeId || currentMenu) && (
                  <span className="menu-actions mt-1.5 flex flex-wrap items-center gap-1.5">
                    {choice.nodeId && (
                      <button
                        className={actionBtnClass}
                        onClick={() => onNavigate(choice.nodeId!)}
                      >
                        {m.ui_choice_target({}, { locale: lang })}
                      </button>
                    )}
                    {currentMenu && kind === 'retry' && (
                      <button className={actionBtnClass} onClick={onRetry}>
                        {m.ui_retry_menu({}, { locale: lang })}
                      </button>
                    )}
                    {currentMenu && kind === 'conditional-retry' && (
                      <button className={actionBtnClass} onClick={onRetry}>
                        {m.ui_conditional_retry({}, { locale: lang })}
                      </button>
                    )}
                    {currentMenu && kind === 'exit' && (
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
            className="menu-variants mt-2.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-[#f8fbfe] px-2.5 py-2 text-[0.82rem]"
            open
          >
            <summary className="cursor-pointer font-semibold text-[var(--accent-sky-deep)]">
              {m.ui_variants_title({}, { locale: lang })}
            </summary>
            <p className="my-1.5 text-muted-foreground">
              {menu.variantNote ?? m.ui_variant_reference({}, { locale: lang })}
            </p>
            <ul className="mt-1 mb-0 pl-4">
              {menu.variants.map((variant) => (
                <li className={variant.active ? 'active' : undefined} key={variant.id}>
                  <strong className={variant.active ? 'text-[var(--accent-leaf)]' : undefined}>
                    {variant.partner}
                    {variant.active ? ' · ' + m.ui_variant_active({}, { locale: lang }) : ''}
                  </strong>
                  <ol className="mt-[0.15rem] mb-[0.45rem] pl-[1.1rem]">
                    {[...variant.choices]
                      .sort((a, b) => a.index - b.index)
                      .map((choice) => (
                        <li className="text-[var(--ink-secondary)]" key={choice.serial ?? choice.index}>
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
        className="game-menu referenced mt-5 rounded-xl border border-dashed border-[#c3b5dd] bg-[#faf7ff] px-3 py-2.5"
        aria-label={m.ui_referenced_menu_title({}, { locale: lang })}
      >
        <h3 className="mb-1.5 flex flex-wrap items-baseline gap-1.5 text-[0.84rem] font-semibold tracking-[0.02em] text-[#5e4687]">
          {m.ui_referenced_menu_title({}, { locale: lang })}
        </h3>
        {menus.map((menu) => renderMenu(menu, 'referenced'))}
      </section>
    )
  }

  return (
    <>
      {current.length > 0 && (
        <section
          className="game-menu current mt-4 rounded-xl border border-[var(--border-soft)] bg-[#f7fafd] px-3 py-2.5"
          aria-label={m.ui_game_menu_title({}, { locale: lang })}
        >
          <h3 className="text-[0.84rem] font-semibold tracking-[0.02em] text-[var(--accent-sky-deep)]">
            {m.ui_game_menu_title({}, { locale: lang })}
          </h3>
          <div className="mt-2">{current.map((menu) => renderMenu(menu, 'current'))}</div>
        </section>
      )}
      {historical.length > 0 && (
        <details className="game-menu historical mt-3.5 rounded-xl border border-[#e7d4a2] bg-[#fffcf2] px-3 py-2.5">
          <summary className="cursor-pointer text-[0.84rem] font-semibold text-[#7a5414]">
            {m.ui_historical_menu_title({}, { locale: lang })}
          </summary>
          <div className="mt-2">{historical.map((menu) => renderMenu(menu, 'historical'))}</div>
        </details>
      )}
    </>
  )
}
