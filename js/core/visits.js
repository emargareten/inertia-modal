import { applyBackdrop, backdropURL, forgetNewModals, leaveOutModal, leftOutBy, takeNewModal } from './backdrop.js'
import { createInfiniteScroll } from './infiniteScroll.js'
import { modalHeaders } from './modalHeaders.js'
import { trackEntry } from './modalHistory.js'
import { flushModals, rememberPrefetched } from './prefetchedModals.js'
import { preserveByDefault } from './preserveOptions.js'
import { loadModal } from './resolver.js'
import { isSameURL } from './url.js'

const parse = (data) => typeof data === 'string' ? JSON.parse(data) : data

/**
 * Give an object a property that gets its value when it is first read.
 */
const defineLazily = (object, name, getValue) => {
  const define = (descriptor) => Object.defineProperty(object, name, {
    ...descriptor, configurable: true, enumerable: true,
  })
  const set = (value) => define({ value, writable: true })

  define({ get: () => set(getValue())[name], set })
}

/**
 * Hook into Inertia's visits, so that a modal opens over the page on the screen and
 * closes back to it. The framework adapter passes:
 *
 * - `router` and `http`: Inertia's router and HTTP client, as the adapter exports them.
 * - `page()`: the whole page on the screen, without the reactivity of the framework, or
 *   nothing before the app mounts.
 * - `onModalChange(callback)`: call back when the modal of the page changes, also on a
 *   visit that replaces the history entry, for which Inertia fires no event.
 */
export const followVisits = ({ router, http, page: currentPage, onModalChange }) => {
  const infiniteScroll = createInfiniteScroll({ router, page: currentPage })
  const track = () => trackEntry(Boolean(currentPage()?.props.modal?.component))

  router.on('before', ({ detail: { visit } }) => {
    visit.headers = modalHeaders(visit, currentPage(), window.location.href)

    preserveByDefault(visit, currentPage)
  })

  http.onResponse((response) => {
    const page = currentPage()

    if ('x-inertia-modal' in response.headers) {
      const { data } = response

      // Inertia shows one response after the other, and reads this one when it is its turn.
      // The page behind the modal may have changed by then, such as a list that got longer.
      // When it is another page by then, Inertia drops a late response by its old component.
      defineLazily(response, 'data', () => {
        const latest = currentPage()
        const backdrop = page && page.component !== latest.component ? page : latest

        return applyBackdrop(backdrop, parse(data), response.headers['x-inertia-modal-backdrop'])
      })
      response.headers['x-inertia'] = 'true'
    } else if ('x-inertia' in response.headers && page?.props.modal) {
      response.data = parse(response.data)
      response.data.props.modal ??= leaveOutModal(response.data.url)
    }

    return response
  })

  router.on('beforeUpdate', ({ detail: { page: nextPage } }) => {
    const page = currentPage()
    const newModal = takeNewModal(nextPage.props.modal)

    if (newModal) {
      nextPage.props.modal = newModal
    }

    // A visit may load a part of another page, such as the page behind the modal, while it
    // stays at the URL of the modal. The modal is then still open.
    const leftOutAt = leftOutBy(nextPage.props.modal)

    if (leftOutAt !== undefined) {
      const staysOpen = nextPage.url === page.url && !isSameURL(leftOutAt, page.url)
        && nextPage.component === page.component

      nextPage.props.modal = staysOpen ? page.props.modal : null
    }

    infiniteScroll.update(page, nextPage, Boolean(page.props.modal && !nextPage.props.modal))

    // Like on any page, later reloads only keep the data of a visit when it became a part
    // of the current URL. `<InfiniteScroll>` leaves the URL alone, for example.
    if (nextPage.props.modal?.backdropURL && nextPage.url === page.url) {
      nextPage.props.modal.backdropURL = backdropURL(page)
    }

    // Inertia loads the component of the page now, before it shows the page. Loading the one
    // of the modal at the same time shows them together.
    if (nextPage.props.modal?.component) {
      loadModal(nextPage.props.modal, nextPage)
    }
  })

  // Inertia fires no event when a visit replaces a history entry, while the modal
  // does not change when a reload of its backdrop adds one.
  router.on('navigate', track)
  onModalChange(track)

  router.on('navigate', forgetNewModals)

  // Prefetched modals include the page they open over, so they are outdated once that page
  // changes, also by a response with validation errors, which Inertia counts as no success.
  router.on('prefetched', ({ detail }) => rememberPrefetched(detail))
  const flush = () => flushModals(router)

  router.on('beforeUpdate', flush)
  router.on('navigate', flush)
  router.on('clientVisit', flush)
}
