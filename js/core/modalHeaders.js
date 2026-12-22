import { backdropURL } from './backdrop.js'

export const CLOSE_HEADER = 'X-Inertia-Modal-Close'

// Tells the server where to load the props of the page behind the modal from.
export const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop'

// What `<InfiniteScroll>` sends when it loads another page of a list.
export const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent'

const RETURN_HEADER = 'x-inertia-modal-return'
const REDIRECT_HEADER = 'X-Inertia-Modal-Redirect'
const STACK_HEADER = 'X-Inertia-Modal-Redirect-Stack'

// Servers limit the size of a header, commonly to 8 KB.
const MAX_REDIRECTS = 20

const wantsReturn = (headers) => Object.entries(headers)
  .some(([name, value]) => name.toLowerCase() === RETURN_HEADER && value && value !== 'false')

/**
 * Put the current modal on top of the close URLs. A modal that is already among
 * them moves to the top, so that modals linking to each other do not pile up. The
 * last URL always stays, since it is the page beneath every modal.
 */
const stackModal = (currentURL, redirects) => {
  const beneath = redirects.slice(0, -1).filter((url) => url !== currentURL)
  const base = redirects.at(-1)

  return currentURL === base
    ? [...beneath, base]
    : [currentURL, ...beneath.slice(0, MAX_REDIRECTS - 2), base]
}

/**
 * The parameters with the page that `<InfiniteScroll>` asks for. The URL of the modal may
 * already have the same parameter with the same value, for a list in the modal itself.
 */
const scrollParameters = (visit, page) => visit.headers[MERGE_INTENT_HEADER]
  ? visit.only.map((name) => page.scrollProps?.[name]?.pageName)
  : []

const isSame = (values, otherValues) => JSON.stringify(values) === JSON.stringify(otherValues)

/**
 * The URL to load the props of the page behind the modal from. Inertia requests these
 * from the URL of the modal, so apply the changes that the visit makes to its parameters
 * to the URL of the page, such as a new filter or the next page of `<InfiniteScroll>`.
 */
const urlOfBackdrop = (visit, page, currentURL) => {
  const url = new URL(backdropURL(page), currentURL)
  const current = new URL(currentURL)

  if (visit.url.pathname !== current.pathname) {
    return url.href
  }

  const pages = scrollParameters(visit, page)

  for (const name of new Set([...current.searchParams.keys(), ...visit.url.searchParams.keys()])) {
    const values = visit.url.searchParams.getAll(name)
    const currentValues = current.searchParams.getAll(name)
    const isUnchanged = isSame(values, currentValues) && !pages.includes(name)
    const isRemoved = values.length === 0

    // A parameter that is removed can also be one of the modal itself, which the page does
    // not have or has with another value.
    if (isUnchanged || (isRemoved && !isSame(url.searchParams.getAll(name), currentValues))) {
      continue
    }

    url.searchParams.delete(name)
    values.forEach((value) => url.searchParams.append(name, value))
  }

  return url.href
}

/**
 * Whether the visit loads the modal again, like `router.reload()` and polling do. As
 * with any page, the modal then keeps its state, such as the input of a form.
 */
const reloadsModal = (visit, currentURL) => visit.async
  && visit.method === 'get'
  && visit.preserveState === true
  && visit.url.pathname === new URL(currentURL).pathname

/**
 * Build the headers that tell the server about the page and modal a visit is made from.
 * Returns a new object, since the visit shares its headers with the options of the caller.
 *
 * `redirectURL` is where the modal goes when it closes, `redirectStack` holds the
 * close URLs of the modals beneath it (nearest first).
 */
export const modalHeaders = (visit, page, currentURL) => {
  const headers = { ...visit.headers }
  // There is no page yet when the app prefetches a page before it mounts.
  const modal = page?.props?.modal
  const [locationURL] = currentURL.split('#')

  if (!modal?.redirectURL) {
    // The server cannot rely on the referer, which an application may limit to the domain.
    return { [REDIRECT_HEADER]: locationURL, ...headers }
  }

  let redirects = [modal.redirectURL, ...(modal.redirectStack ?? [])]
    // Headers only support a few characters, while a URL may not be encoded yet.
    .map((url) => new URL(url, currentURL).href)

  if (headers[CLOSE_HEADER] && redirects.length > 1) {
    // Closing to the modal beneath: hand it back its own close URL.
    redirects = redirects.slice(1)
  } else if (wantsReturn(headers)) {
    redirects = stackModal(locationURL, redirects)
  }

  const [redirectURL, ...redirectStack] = redirects

  headers['X-Inertia-Modal-Key'] = modal.key
  headers['X-Inertia-Modal-URL'] = locationURL
  headers[REDIRECT_HEADER] = redirectURL

  if (redirectStack.length > 0) {
    headers[STACK_HEADER] = JSON.stringify(redirectStack)
  } else {
    delete headers[STACK_HEADER]
  }

  if (reloadsModal(visit, currentURL)) {
    headers['X-Inertia-Modal-Reload'] = 'true'
  }

  // These are what makes a visit partial for Inertia.
  if (visit.only.length > 0 || visit.except.length > 0 || visit.reset.length > 0) {
    headers[BACKDROP_HEADER] ??= urlOfBackdrop(visit, page, currentURL)
  }

  return headers
}
