import { useHydrated, useLocation, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { NativeSelect } from './components/ui/native-select'
import { isLang, LANG_KEY, LANG_LABEL, LANGS, m, type Lang } from './i18n'
import { LANGUAGE_COOKIE } from './language'

export function LocaleSwitcher({ lang }: { lang: Lang }) {
  const navigate = useNavigate()
  const href = useLocation({ select: (location) => location.href })
  const hydrated = useHydrated()
  const [pending, setPending] = useState<Lang | null>(null)

  async function changeLanguage(next: string) {
    if (!isLang(next) || next === lang || pending) return
    setPending(next)
    document.cookie = LANGUAGE_COOKIE + '=' + next + '; path=/; max-age=31536000; SameSite=Lax'
    try {
      await navigate({
        href: href.replace(/^\/[^/?#]+/, '/' + LANG_KEY[next]),
        resetScroll: false,
      })
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="lang flex items-center">
      <NativeSelect
        tone="mast"
        className="max-[760px]:h-8 max-[760px]:max-w-[5rem] max-[760px]:px-1.5 max-[760px]:text-[0.74rem] [&_option]:bg-[#fffef8] [&_option]:text-[#233b31]"
        aria-label={m.ui_language({}, { locale: lang })}
        value={pending ?? lang}
        disabled={!hydrated || pending !== null}
        onChange={(event) => void changeLanguage(event.target.value)}
      >
        {LANGS.map((value) => (
          <option value={value} key={value} lang={value}>
            {LANG_LABEL[value]}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}
