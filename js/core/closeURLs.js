import { CLOSE_HEADER, RETURN_HEADER } from './modalHeaders.js'
import { isSameURL, onThisOrigin } from './url.js'

/**
 * Where the modal and the modals beneath it close to, nearest first. The last one is the page
 * beneath every modal. A modal that was opened directly, or always closes to its base URL, only
 * has that one.
 */
export const closeURLs = ({ baseURL, closeURLs: urls }) => urls?.length > 0 ? urls : [baseURL]

/**
 * The URL that the modal closes to. A modal that closes to the page it opened over closes
 * to that page as it is now, which may have been loaded with other data while the modal
 * was open, such as a filter. Other close URLs, such as a previous modal or the base URL of
 * `forceBase()`, stay as they are.
 */
export const closeURL = (modal) => {
  const [url] = closeURLs(modal)
  const { backdropURL, openedOver, forceBase } = modal

  return backdropURL && openedOver && !forceBase && isSameURL(url, openedOver)
    ? new URL(backdropURL, window.location.href).href
    : url
}

const wantsReturn = (headers) => Object.entries(headers)
  .some(([name, value]) => name.toLowerCase() === RETURN_HEADER && value && value !== 'false')

/**
 * The path of a URL as Laravel routes it. A link may encode other characters than `route()` does,
 * such as the `@` of an email address, or end with a slash.
 */
const routePath = (url) => new URL(onThisOrigin(url)).pathname
  .replace(/(%[\da-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded)
    } catch {
      return encoded
    }
  })
  .replace(/\/+$/, '')

/**
 * The parameters of a URL as PHP reads them: all values of a list or an object belong to one
 * parameter. Laravel writes the index of every value in a list, while Inertia leaves it out.
 */
const readParams = (url) => {
  const params = Object.create(null)

  for (const [name, value] of new URL(onThisOrigin(url)).searchParams) {
    const values = params[name.split('[')[0]] ??= []
    const [list] = name.split('[]')
    const index = values.filter(([other]) => other.startsWith(`${list}[`)).length

    values.push([name.replace('[]', `[${index}]`), value])
  }

  return params
}

/**
 * Whether two URLs show the same modal. The server may see another origin than the browser.
 *
 * A modal may be reached again with other parameters, such as the active tab. These only matter
 * when both URLs have a different value for the same one, unless they have to match exactly.
 */
const isSameModal = (url, otherURL, exactly) => {
  const [params, otherParams] = [url, otherURL].map(readParams)

  return routePath(url) === routePath(otherURL)
    && Object.keys({ ...params, ...otherParams }).every((name) => name in params && name in otherParams
      ? JSON.stringify(params[name]) === JSON.stringify(otherParams[name])
      : !exactly)
}

/**
 * Put the modal on the screen on top of the close URLs. When it is already among them, it moves
 * to the top, so that modals linking to each other do not pile up. The last URL always stays.
 */
const stackModal = (url, urls) => isSameModal(url, urls.at(-1), true)
  ? urls
  : [url, ...urls.filter((other) => !isSameModal(url, other, true))]

/**
 * Where a modal closes to that a visit with the headers opened over the page on the screen. There
 * are no URLs when the last one, of the page beneath every modal, leads to this modal instead:
 * only its base URL is left then.
 *
 * A modal may be reached without closing the modals above it, such as through a link or a redirect
 * after a form. Its own URL is then among the close URLs, and only the ones beneath it are left.
 */
export const nextCloseURLs = (page, url, headers) => {
  const { _modal: modal } = page.props
  const shownURL = onThisOrigin(page.url)
  const isShown = isSameModal(url, shownURL, true)

  if (!modal) {
    return isShown ? [] : [shownURL]
  }

  const urls = closeURLs(modal)
  const closes = Boolean(headers[CLOSE_HEADER])

  // The visit tells where this modal closes to, even when it is also further down.
  if (closes || wantsReturn(headers)) {
    const next = closes ? urls.slice(1) : stackModal(shownURL, urls)

    return next.length > 0 && isSameModal(url, next[0], true) ? next.slice(1) : next
  }

  // The modal on the screen loads again, such as for its deferred props.
  if (isShown) {
    return urls
  }

  // Between modals that share a path, the parameters are all that sets them apart. A page may
  // share the path of its modals as well.
  const isExact = routePath(url) === routePath(shownURL)
  const own = urls.findIndex((other, index) => isSameModal(url, other, isExact || index === urls.length - 1))

  return urls.slice(own + 1)
}
