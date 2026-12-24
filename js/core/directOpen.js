import { addPage, backdropURL } from './backdrop.js'
import { BACKDROP_HEADER, DIRECT_HEADER } from './modalHeaders.js'
import { forgetModal } from './rememberedModal.js'
import { parse, readLazily } from './response.js'
import { readStored, store } from './storage.js'
import { isSameURL, onThisOrigin } from './url.js'

// Otherwise modals that lead to each other as the page behind them would keep loading.
const MAX_MODALS = 10
const MAX_REDIRECTS = 10

const STORAGE_KEY = 'inertia-modal-reloaded'

/**
 * Whether the page only has a modal, which was opened directly, such as by a refresh or a
 * shared link. Its component is the one of the modal then, which should not show as a page.
 */
export const isDirect = (page) => Boolean(page?.props?.modal?.direct)

/**
 * Whether the browser started with HTML from server-side rendering.
 */
export const isServerRendered = () => Boolean(document.querySelector('[data-server-rendered]'))

const isPage = ({ status, headers }) => status < 400 && 'x-inertia' in headers

/**
 * Load a page from the URL. The browser follows a redirect by itself, but does not tell the
 * fragment of the URL that it leads to, so Laravel leaves a redirect to one to the client.
 */
const follow = async (url, send, redirects = 0) => {
  const response = await send(url)
  const location = response.headers['x-inertia-redirect']
  const next = location && new URL(location, onThisOrigin(url))
  const canFollow = next && redirects < MAX_REDIRECTS && next.host === window.location.host

  return canFollow ? follow(next.href, send, redirects + 1) : { response, loadedFrom: url }
}

/**
 * Whether to load the modal again, since the server got new assets after it rendered that. Only
 * once, or a cache that still has the old modal would have the browser reload it forever.
 */
const needsNewAssets = ({ status, headers }, page) => {
  const version = headers['x-inertia-version']

  if (status !== 409 || !version || version === page.version) {
    return false
  }

  const reloaded = `${version} ${page.url}`

  // Without storage, there is no telling whether it was reloaded.
  return readStored(STORAGE_KEY) !== reloaded && store(STORAGE_KEY, reloaded)
}

/**
 * Add the modal that turned out to be behind the modal on the screen. Closing leads to it
 * first, and then to the page behind it.
 */
const addModal = ({ deferredProps, ...page }, { redirectURL, flash }) => {
  const { modal } = page.props
  const redirectStack = [...modal.redirectStack ?? [], redirectURL]

  return {
    ...page,
    props: {
      ...page.props,
      modal: { ...modal, redirectStack, backdropURL: redirectURL, openedOver: redirectURL, flash: { ...modal.flash, ...flash } },
    },
  }
}

const isLoop = ({ url, props: { modal } }, { redirectURL }) => {
  const urls = [url, modal.redirectURL, ...modal.redirectStack ?? []]

  return urls.length > MAX_MODALS || urls.some((other) => isSameURL(other, redirectURL))
}

/**
 * The scroll positions that Inertia keeps in the history entry of the page.
 */
const scrollPositions = () => {
  const { documentScrollPosition, scrollRegions = [] } = window.history.state ?? {}

  return { documentScrollPosition, scrollRegions }
}

const scrollBackTo = ({ documentScrollPosition, scrollRegions }) => window.requestAnimationFrame(() => {
  if (documentScrollPosition) {
    window.scrollTo(documentScrollPosition.left, documentScrollPosition.top)
  }

  document.querySelectorAll('[scroll-region]').forEach((region, index) => {
    if (scrollRegions[index]) {
      region.scrollTo(scrollRegions[index].left, scrollRegions[index].top)
    }
  })
})

/**
 * Loads the page behind a modal that was opened directly, whenever a page that only has such a
 * modal is on the screen. The modal stays open as it is when the page behind it arrives.
 */
export const createDirectOpen = ({ router, page: currentPage, onModalChange }) => {
  let loading

  // The modal whose page did not load, and the URL of that page, which the browser goes to.
  let failed = {}

  // Inertia already restores these after a refresh or going back, while there is nothing to
  // scroll yet, and forgets the ones of the scroll regions with the next visit.
  let positions = scrollPositions()

  // When the user comes back from another site, Inertia replaces the first page by the one in
  // the history, which may have the page behind the modal, and then reports it.
  let isFirstPage = true

  /**
   * Whether the browser is leaving the modal on the screen for a page that failed to load. The
   * modal may still change until then, such as by its deferred props.
   */
  const isLeaving = () => isDirect(currentPage()) && failed.key === currentPage().props.modal.key
    && failed.url === backdropURL(currentPage())

  const isWaitingFor = (url) => isDirect(currentPage()) && backdropURL(currentPage()) === url

  /**
   * Turn the answer into the page to show, based on the page that is on the screen by then.
   */
  const receive = (request, answer, loadedFrom) => {
    const page = currentPage()

    // Inertia ignores a late answer for the component that was on the screen before.
    if (!isWaitingFor(request.url)) {
      return { ...answer, component: request.component }
    }

    if (!isDirect(answer)) {
      request.arrivedComponent = answer.component

      // Inertia only keeps what the modal remembers, such as a form, for the same component.
      return { ...addPage(page, answer, loadedFrom, request.props), component: page.component }
    }

    if (isLoop(page, answer.props.modal)) {
      console.error(`The modal at ${page.url} has no page behind it, since the base URLs lead back to the same modals.`)

      return { ...page, deferredProps: undefined }
    }

    return addModal(page, answer.props.modal)
  }

  const finish = (request) => {
    loading = loading === request ? undefined : loading
  }

  const load = (url) => {
    const { component, props } = currentPage()
    const request = { url, component, props }

    // Only the request goes to the page. For Inertia, this visit stays at the URL of the modal,
    // so it keeps the history entry, and is cancelled when the user leaves the modal.
    router.visit(window.location.href, {
      async: true,
      replace: true,
      preserveScroll: true,
      preserveState: true,
      headers: {
        [BACKDROP_HEADER]: {
          url,
          headers: { [DIRECT_HEADER]: 'true' },
          load: async (send) => {
            const { response, loadedFrom } = await follow(url, send)

            if (isPage(response)) {
              const { data } = response

              return readLazily(response, () => receive(request, parse(data), loadedFrom))
            }

            // Such as an error, or a page without Inertia. Load it in full, so that the user sees
            // the same as without the modal. This has no answer for Inertia, since the browser
            // leaves the page.
            if (isWaitingFor(url)) {
              failed = { url, key: currentPage().props.modal.key }

              if (needsNewAssets(response, currentPage())) {
                window.location.reload()
              } else {
                // Or the modal would lead here again the next time.
                forgetModal()
                window.location.replace(onThisOrigin(url))
              }
            }

            finish(request)

            return new Promise(() => {})
          },
        },
      },
      onCancelToken: ({ cancel }) => {
        request.cancel = cancel
      },
      onStart: () => {
        loading = request
      },
      onBeforeUpdate: (nextPage) => {
        nextPage.component = request.arrivedComponent ?? nextPage.component
        finish(request)
      },
      onFinish: () => {
        finish(request)

        if (request.arrivedComponent) {
          scrollBackTo(positions)
        }
      },
    })
  }

  const update = () => {
    if (isFirstPage || isLeaving()) {
      return
    }

    const url = isDirect(currentPage()) ? backdropURL(currentPage()) : undefined

    if (loading && loading.url !== url) {
      loading.cancel()
      finish(loading)
    }

    if (url && !loading) {
      load(url)
    }
  }

  // Let Inertia finish showing the page first.
  const updateSoon = () => queueMicrotask(update)

  router.on('navigate', () => {
    positions = isFirstPage ? positions : scrollPositions()
    isFirstPage = false
    updateSoon()
  })
  router.on('clientVisit', updateSoon)
  onModalChange(updateSoon)

  return {
    isLeaving,

    /**
     * Whether the visit loads the page behind the modal.
     */
    isLoading: (visit) => Boolean(visit.headers[BACKDROP_HEADER]?.load),
  }
}
