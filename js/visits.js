import { http, router, usePage } from '@inertiajs/vue3'
import { toRaw, watch } from 'vue'
import { applyBackdrop, backdropURL, forgetNewModals, leaveOutModal, leftOutBy, takeNewModal } from './backdrop.js'
import { restartInfiniteScroll } from './infiniteScroll.js'
import { modalHeaders } from './modalHeaders.js'
import { trackEntry } from './modalHistory.js'
import { flushModals, rememberPrefetched } from './prefetchedModals.js'
import { preserveByDefault } from './preserveOptions.js'
import { isSameURL } from './url.js'

const parse = (data) => typeof data === 'string' ? JSON.parse(data) : data

/**
 * Hook into Inertia's visits, so that a modal opens over the page on the screen and
 * closes back to it.
 */
export const followVisits = (app) => {
  const page = usePage()
  const track = () => trackEntry(Boolean(page.props?.modal?.component))

  router.on('before', ({ detail: { visit } }) => {
    visit.headers = modalHeaders(visit, page, window.location.href)

    preserveByDefault(visit)
  })

  http.onResponse((response) => {
    // `usePage()` only has a part of the page data.
    const currentPage = app.config.globalProperties.$page

    if ('x-inertia-modal' in response.headers) {
      response.data = applyBackdrop(currentPage, parse(response.data), response.headers['x-inertia-modal-backdrop'])
      response.headers['x-inertia'] = 'true'
    } else if ('x-inertia' in response.headers && currentPage?.props.modal) {
      response.data = parse(response.data)
      response.data.props.modal ??= leaveOutModal(response.data.url)
    }

    return response
  })

  router.on('beforeUpdate', ({ detail: { page: nextPage } }) => {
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

      nextPage.props.modal = staysOpen ? toRaw(page.props.modal) : null
    }

    if (page.props.modal && !nextPage.props.modal) {
      restartInfiniteScroll(page, nextPage)
    }

    // Like on any page, later reloads only keep the data of a visit when it became a part
    // of the current URL. `<InfiniteScroll>` leaves the URL alone, for example.
    if (nextPage.props.modal?.backdropURL && nextPage.url === page.url) {
      nextPage.props.modal.backdropURL = backdropURL(page)
    }
  })

  // Inertia fires no event when a visit replaces a history entry, while the modal
  // does not change when a reload of its backdrop adds one.
  router.on('navigate', track)
  watch(() => page.props?.modal, track)

  router.on('navigate', forgetNewModals)

  // Prefetched modals include the page they open over, so they are outdated once that page
  // changes, also by a response with validation errors, which Inertia counts as no success.
  router.on('prefetched', ({ detail }) => rememberPrefetched(detail))
  router.on('beforeUpdate', flushModals)
  router.on('navigate', flushModals)
  router.on('clientVisit', flushModals)
}
