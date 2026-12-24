export const CLOSE_HEADER = 'X-Inertia-Modal-Close'

// Tells where to load props of the page behind the modal from. It does not leave the browser.
export const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop'

// Has a modal answer as if its URL was opened directly, with its own base URL.
export const DIRECT_HEADER = 'X-Inertia-Modal-Direct'

// What `<InfiniteScroll>` sends when it loads another page of a list.
export const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent'

// Has the modal on the screen open again when the next one closes, in any case that the app
// writes it in.
export const RETURN_HEADER = 'x-inertia-modal-return'

/**
 * Whether the visit loads the modal again, like `router.reload()` and polling do. As
 * with any page, the modal then keeps its state, such as the input of a form.
 */
const reloadsModal = (visit, currentURL) => visit.async
  && visit.method === 'get'
  && visit.preserveState === true
  && visit.url.pathname === new URL(currentURL).pathname

/**
 * Build the headers that tell the server about the modal a visit is made from, for it to know
 * whether it answers with the same one. Returns a new object, since the visit shares its headers
 * with the options of the caller.
 */
export const modalHeaders = (visit, page, currentURL) => {
  // There is no page yet when the app prefetches a page before it mounts.
  const modal = page?.props?._modal

  return {
    ...visit.headers,
    ...(modal && { 'X-Inertia-Modal-Key': modal.key, 'X-Inertia-Modal-URL': currentURL.split('#')[0] }),
    ...(modal && reloadsModal(visit, currentURL) && { 'X-Inertia-Modal-Reload': 'true' }),
  }
}
