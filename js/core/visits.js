import { applyBackdrop, backdropURL, forgetNewModals, isRedirectedDirectly, leaveOutModal, leftOutBy, moveBackdrop, takeNewModal, unchanged } from './backdrop.js'
import { createBackdropLoader } from './backdropLoader.js'
import { closeURL } from './closeURLs.js'
import { createInfiniteScroll } from './infiniteScroll.js'
import { CLOSE_HEADER, REDIRECT_HEADER, RELOAD_HEADER } from './modalHeaders.js'
import { trackEntry } from './modalHistory.js'
import { giveKey, newKey, reloadsModal } from './modalKey.js'
import { setOpener } from './openModal.js'
import { createPageProps, followBackdrop, rememberLoaded } from './pageProps.js'
import { sendToPages, takePartOfPage } from './pageRequests.js'
import { flushModals, rememberPrefetched } from './prefetchedModals.js'
import { preserveByDefault, whenAnswered } from './preserveOptions.js'
import { rememberModal } from './rememberedModal.js'
import { forgetModalState } from './rememberedState.js'
import { loadModal } from './resolver.js'
import { parse, readLazily } from './response.js'
import { isSamePath, isSameURL, onThisOrigin } from './url.js'

/**
 * Whether the user still sees the page that a response was for. The page behind a modal that
 * was opened directly may have arrived since, while the modal stays open.
 */
const isStillShown = (page, latest) => page.component === latest.component
  || (page.props._modal?.key !== undefined && page.props._modal.key === latest.props._modal?.key)

/**
 * Hook into Inertia's visits, so that a modal opens over the page on the screen and
 * closes back to it. The framework adapter passes:
 *
 * - `router` and `http`: Inertia's router and HTTP client, as the adapter exports them.
 * - `page()`: the whole page on the screen, without the reactivity of the framework, or
 *   nothing before the app mounts.
 * - `onModalChange(callback)`: call back when the modal of the page changes, also on a
 *   visit that replaces the history entry, for which Inertia fires no event.
 * - `closeModal()`: close the modal on the screen.
 */
export const followVisits = ({ router, http, page: currentPage, onModalChange, closeModal }) => {
  const infiniteScroll = createInfiniteScroll({ router, page: currentPage })
  const pageProps = createPageProps({ router, page: currentPage })
  const backdropLoader = createBackdropLoader({ router, page: currentPage, onModalChange })
  const track = () => {
    trackEntry(Boolean(currentPage()?.props._modal?.component))

    if (!backdropLoader.isLeaving()) {
      rememberModal(currentPage())
    }
  }

  router.on('before', ({ detail: { visit } }) => {
    if (backdropLoader.isLoading(visit)) {
      return
    }

    const onAnswer = pageProps.request(visit)
    const modal = currentPage()?.props._modal

    if (modal && visit.method !== 'get') {
      visit.headers[REDIRECT_HEADER] = onThisOrigin(closeURL(modal))
    }

    if (reloadsModal(visit, currentPage())) {
      visit.headers[RELOAD_HEADER] = 'true'
    }

    preserveByDefault(visit, currentPage)

    if (onAnswer) {
      whenAnswered(visit, onAnswer)
    }
  })

  const onResponse = (response, headers, requestedFrom) => {
    const page = currentPage()

    if (CLOSE_HEADER.toLowerCase() in response.headers) {
      closeModal()
      response.headers['x-inertia'] = 'true'

      return readLazily(response, () => unchanged(currentPage()))
    }

    if ('x-inertia-modal' in response.headers) {
      const { data } = response

      // Inertia shows one response after the other, and reads this one when it is its turn.
      // The page behind the modal may have changed by then, such as a list that got longer.
      // When it is another page by then, Inertia drops a late response by its old component.
      readLazily(response, () => {
        const latest = currentPage()
        const backdrop = page && !isStillShown(page, latest) ? page : latest
        const answer = parse(data)
        const { props } = answer

        giveKey(answer, headers, requestedFrom)

        // The modal asked for this before the page behind it arrived. The page had the component
        // of the modal until then, and Inertia ignores a late response for another component.
        if (backdrop === latest && answer.component === latest.props._modal?.openedAs && isSamePath(answer.url, latest.url)) {
          answer.component = latest.component
        }

        return rememberLoaded(applyBackdrop(backdrop, answer, headers), props)
      })
      response.headers['x-inertia'] = 'true'
    } else if ('x-inertia' in response.headers && page?.props._modal) {
      response.data = parse(response.data)
      response.data.props._modal ??= leaveOutModal(response.data.url)
    }

    return response
  }

  sendToPages({ http, page: currentPage, backdropLoader, onResponse })
  setOpener({ router, page: currentPage })

  router.on('beforeUpdate', ({ detail: { page: nextPage } }) => {
    const page = currentPage()
    const newModal = takeNewModal(nextPage.props._modal)

    if (newModal) {
      nextPage.props._modal = newModal
    }

    if (isRedirectedDirectly(nextPage.props._modal)) {
      nextPage.props._modal = { ...nextPage.props._modal, key: newKey() }
    }

    const leftOutAt = leftOutBy(nextPage.props._modal)
    const part = takePartOfPage(nextPage)

    if (leftOutAt !== undefined) {
      // A visit may load a part of another page while it stays at the URL of the modal. The
      // modal is then still open.
      const staysOpen = nextPage.url === page.url && !isSameURL(leftOutAt, page.url)
        && nextPage.component === page.component

      nextPage.props._modal = staysOpen ? page.props._modal : null
    }

    if (part && page.props._modal) {
      const isMoved = pageProps.movesPage(part)

      nextPage.url = isMoved ? followBackdrop(page.url, backdropURL(page), part.loadedFrom) : page.url
      nextPage.props._modal = isMoved ? moveBackdrop(page, part.loadedFrom) : page.props._modal
    }

    // The history entry also has the modal in it.
    if (nextPage.props._modal) {
      nextPage.encryptHistory ||= page.encryptHistory
    }

    forgetModalState(page, nextPage)

    const closesModal = Boolean(page.props._modal && !nextPage.props._modal)
    const isRefreshed = Boolean(page.props._modal?.refresh && !nextPage.props._modal?.refresh)

    pageProps.update(nextPage)
    infiniteScroll.update(page, nextPage, closesModal || isRefreshed)

    // Inertia loads the component of the page now, before it shows the page. Loading the one
    // of the modal at the same time shows them together.
    if (nextPage.props._modal?.component) {
      loadModal(nextPage.props._modal, nextPage)
    }
  })

  // No event tells about every change: Inertia only reports a visit that adds a history entry
  // with `navigate`, and the modal stays the same when only its URL changes, or its backdrop.
  router.on('navigate', track)
  router.on('success', track)
  router.on('clientVisit', track)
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
