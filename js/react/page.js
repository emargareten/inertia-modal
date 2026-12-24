let page
const modalListeners = new Set()

/**
 * The page on the screen, or nothing before `setupModal()`. Inertia's React adapter only
 * gives the page through React context, so it comes from `<Modals>` as React renders it,
 * and from Inertia's events when React has to wait before it can render the page.
 */
export const currentPage = () => page

/**
 * Call back when the modal of the page changes.
 */
export const onModalChange = (callback) => {
  modalListeners.add(callback)
}

/**
 * Take the page that is on the screen now.
 */
export const showsPage = (nextPage) => {
  const modalChanged = nextPage?.props?._modal !== page?.props?._modal

  page = nextPage

  if (modalChanged) {
    modalListeners.forEach((callback) => callback())
  }
}

/**
 * Take the page that `<Modals>` rendered. React renders copies of the page that Inertia
 * shows, for the first page and when flash data arrives, without what Inertia adds to it,
 * such as `initialDeferredProps`. A copy keeps the page that is already known.
 */
export const rendersPage = (nextPage) => {
  if (nextPage.props !== page?.props) {
    showsPage(nextPage)
  }
}

/**
 * Follow the page through Inertia's events, which report the pages it shows: the first
 * one, visits, going back in the history, partial reloads and client-side visits. They
 * come after the page rendered, so `<Modals>` passes on the page sooner, where it is rendered.
 */
export const followPages = (router) => {
  const follow = ({ detail }) => {
    if (detail.page) {
      showsPage(detail.page)
    }
  }

  router.on('navigate', follow)
  router.on('success', follow)
  router.on('clientVisit', follow)

  // A response with validation errors at the same URL gets no `navigate` or `success`.
  // Inertia 3.5 and later report its page with the `error` event.
  router.on('error', follow)
}
