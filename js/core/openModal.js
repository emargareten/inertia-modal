import { applyBackdrop, backdropURL, takeNewModal } from './backdrop.js'
import { whileClosing } from './modalHistory.js'
import { newKey } from './modalKey.js'
import { forgetModalState } from './rememberedState.js'
import { withoutOrigin } from './url.js'

let context
let isCancelling = false

// Whether the visit on its way has its answer, and is only running its callbacks.
let isAnswered = false

/**
 * Give `openModal()` Inertia's `router`, and `page()`, the whole page on the screen.
 */
export const setOpener = (options) => {
  context = options

  for (const [event, answered] of [['start', false], ['success', true], ['error', true], ['finish', false]]) {
    options.router.on(event, () => {
      isAnswered = answered
    })
  }
}

/**
 * Open a modal over the page on the screen without a request, as if the server answered with the
 * component and the props. The route of the modal still answers when the browser loads its URL.
 */
export const openModal = (url, component, { props = {}, headers = {} } = {}) => {
  if (!context) {
    throw new Error('Set up Inertia Modal first, with the `modal` plugin in Vue or `setupModal()` in React.')
  }

  const { router, page: currentPage } = context
  const visit = {
    preserveScroll: true,
    // Inertia asks this with the page that it is about to show, which has these options as well.
    // The history of the browser can't store a function.
    preserveState: (nextPage) => {
      delete nextPage.preserveState
      forgetModalState(currentPage(), nextPage)

      return true
    },
    // Inertia calls this before it reads the rest, once earlier changes to the page are done.
    props: () => {
      const page = currentPage()
      const modal = { key: newKey(), component, props, baseUrl: backdropURL(page) }
      // Like Inertia's visits, this takes the route objects of Laravel Wayfinder as well.
      const answer = { component, url: withoutOrigin(url.url ?? url), props: { errors: {}, _modal: modal } }
      const { props: nextProps, ...next } = applyBackdrop(page, answer, headers)

      // Only responses need this.
      takeNewModal(modal)
      Object.assign(visit, next)

      return nextProps
    },
  }

  // A visit that is still on its way would replace this modal once it arrives. Its `onCancel` may
  // open a modal as well. One that has its answer did not fail, such as a form that was saved.
  if (!isCancelling && !isAnswered) {
    isCancelling = true

    try {
      router.cancelAll({ async: false, prefetch: false })
    } finally {
      isCancelling = false
    }
  }

  const closing = whileClosing()

  closing ? closing.then(() => router.push(visit)) : router.push(visit)
}
