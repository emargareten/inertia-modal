export const CLOSE_HEADER = 'X-Inertia-Modal-Close'

// Tells where to load props of the page behind the modal from. It does not leave the browser.
export const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop'

// Has a modal answer as if its URL was opened directly, with its own base URL.
export const DIRECT_HEADER = 'X-Inertia-Modal-Direct'

// What `<InfiniteScroll>` sends when it loads another page of a list.
export const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent'

const RETURN_HEADER = 'x-inertia-modal-return'

// Where the modal goes when it closes, and the close URLs of the modals beneath it.
export const REDIRECT_HEADER = 'X-Inertia-Modal-Redirect'
export const STACK_HEADER = 'X-Inertia-Modal-Redirect-Stack'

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
  const modal = page?.props?._modal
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

  return headers
}
