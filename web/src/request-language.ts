import { redirect } from '@tanstack/react-router'
import type { ParsedLocation } from '@tanstack/react-router'
import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'
import { LANG_KEY } from './i18n'
import { preferredLanguage } from './language'

const requestLanguage = createIsomorphicFn()
  .server(() => preferredLanguage(getRequestHeader('cookie'), getRequestHeader('accept-language')))
  .client(() => preferredLanguage(document.cookie, navigator.languages.join(',')))

export function legacyLocaleRedirect(location: ParsedLocation, pathname?: string) {
  const href = pathname ? location.href.replace(/^[^?#]*/, pathname) : location.href
  return redirect({
    href: '/' + LANG_KEY[requestLanguage()] + href,
    headers: { Vary: 'Cookie, Accept-Language' },
    replace: true,
  })
}
