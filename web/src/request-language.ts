import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'
import { languageFromCookies } from './language'

/**
 * One language cookie is the single source of truth on both sides of the
 * request. The server reads the request header; the browser reads the same
 * cookie. No second localStorage preference or serialized locale is involved.
 */
export const requestLanguage = createIsomorphicFn()
  .server(() => languageFromCookies(getRequestHeader('cookie')))
  .client(() => languageFromCookies(document.cookie))
