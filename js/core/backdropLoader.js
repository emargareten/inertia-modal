import { addPage, backdropURL, withoutBackdrop } from './backdrop.js'
import { closeURLs } from './closeURLs.js'
import { BACKDROP_HEADER, DIRECT_HEADER } from './modalHeaders.js'
import { stayAtModal } from './pageRequests.js'
import { preserveStateWhen } from './preserveOptions.js'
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
export const isDirect = (page) => Boolean(page?.props?._modal?.direct)

/**
 * Where the page behind the modal has to load from, when it isn't there yet, or has to load again
 * since the modal asked for that with `refreshPage()`.
 */
const neededPage = (page) => {
  const { refresh } = page?.props?._modal ?? {}

  return isDirect(page) || refresh ? { key: refresh?.key, url: refresh?.url ?? backdropURL(page) } : undefined
}

export const needsPage = (page) => Boolean(neededPage(page))

/**
 * The URL of the page that is about to show behind the modal, when that is not the page on the
 * screen: there is none yet, or the base URL of the modal leads to another one.
 */
export const awaitedURL = (page) => isDirect(page) || page?.props._modal?.refresh?.url ? neededPage(page).url : undefined

const isSamePage = (needed, other) => needed?.key === other?.key && needed?.url === other?.url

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
 * Have the browser go to a redirect that can't be followed, such as one to another site. Inertia
 * would otherwise repeat the visit with the same options, which leads to the page that redirects.
 */
const leaveToRedirect = (response, loadedFrom) => {
  const { 'x-inertia-redirect': location, ...headers } = response.headers

  return location
    ? { ...response, headers: { ...headers, 'x-inertia-location': new URL(location, onThisOrigin(loadedFrom)).href } }
    : response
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
const addModal = ({ deferredProps, ...page }, { baseUrl, flash }) => {
  const { _modal: modal } = page.props
  const { refresh } = modal

  return {
    ...page,
    props: {
      ...page.props,
      _modal: {
        ...modal,
        closeURLs: [...closeURLs(modal), baseUrl],
        flash: { ...modal.flash, ...flash },
        // The page that a refresh replaces is still on the screen.
        ...(refresh ? { refresh: { ...refresh, url: baseUrl } } : { backdropURL: baseUrl, openedOver: baseUrl }),
      },
    },
  }
}

const isLoop = ({ url, props: { _modal: modal } }, { baseUrl }) => {
  const urls = [url, ...closeURLs(modal)]

  return urls.length > MAX_MODALS || urls.some((other) => isSameURL(other, baseUrl))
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
 * Loads the page behind a modal whenever the modal on the screen needs that: when it was opened
 * directly, so that there is no page yet, and when it asks to load the page again. The modal stays
 * open as it is when the page arrives.
 */
export const createBackdropLoader = ({ router, page: currentPage, onModalChange }) => {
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
  const isLeaving = () => isDirect(currentPage()) && failed.modalKey === currentPage().props._modal.key
    && failed.url === neededPage(currentPage()).url

  const isWaitingFor = (request) => isSamePage(neededPage(currentPage()), request)

  /**
   * An answer that leaves the page on the screen as it is. Inertia ignores one for the component
   * that was on the screen before, and otherwise nothing changes.
   */
  const samePage = (request) => ({ ...currentPage(), component: request.component, deferredProps: undefined })

  /**
   * Turn the answer into the page to show, based on the page that is on the screen by then.
   */
  const receive = (request, answer, loadedFrom) => {
    const page = currentPage()

    if (!isWaitingFor(request)) {
      return samePage(request)
    }

    if (!isDirect(answer)) {
      request.arrivedComponent = answer.component
      request.keepsState = isDirect(page) || (answer.component === page.component && isSameURL(answer.url, backdropURL(page)))

      const modalOnly = isDirect(page) ? page : withoutBackdrop(page)

      // Inertia only keeps what the modal remembers, such as a form, for the same component.
      return { ...addPage(modalOnly, answer, loadedFrom, request.props), component: page.component }
    }

    if (isLoop(page, answer.props._modal)) {
      console.error(`The modal at ${page.url} has no page behind it, since the base URLs lead back to the same modals.`)

      return { ...page, deferredProps: undefined }
    }

    return addModal(page, answer.props._modal)
  }

  const finish = (request) => {
    loading = loading === request ? undefined : loading
  }

  /**
   * A refresh that failed is not tried again with every change of the modal. The page on the
   * screen stays, so that one shows the flash data that was waiting for another page.
   */
  const forgetRefresh = () => {
    const { flash } = currentPage().props._modal

    router.replaceProp('_modal', ({ refresh, flash, ...modal }) => modal, {
      // Older versions of Inertia would load these again.
      deferredProps: undefined,
      ...(Object.keys(flash ?? {}).length > 0 ? { flash } : { preserveFlash: true }),
    })
  }

  const load = ({ key, url }) => {
    const { component, props } = currentPage()
    const request = { key, url, component, props, isDirect: isDirect(currentPage()), keepsState: true }

    request.arrival = new Promise((resolve) => {
      request.arrive = resolve
    })

    // Only the request goes to the page. For Inertia, this visit stays at the URL of the modal,
    // so it keeps the history entry, and is cancelled when the user leaves the modal.
    router.visit(window.location.href, {
      async: true,
      replace: true,
      preserveScroll: () => request.keepsState,
      preserveState: preserveStateWhen(() => request.keepsState),
      // Keeps the flash data of a page that stays, without firing its event again.
      deferredProps: !request.isDirect && !props._modal.refresh.url,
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

            // Such as an error, or a page without Inertia. When there already is a page, Inertia
            // reports this like for any reload that fails.
            if (isWaitingFor(request) && !isDirect(currentPage())) {
              request.failure = stayAtModal(leaveToRedirect(response, loadedFrom), url)

              return request.failure
            }

            // Otherwise load it in full, so that the user sees the same as without the modal. This
            // has no answer for Inertia, since the browser leaves the page.
            if (isWaitingFor(request)) {
              failed = { url, modalKey: currentPage().props._modal.key }

              if (needsNewAssets(response, currentPage())) {
                window.location.reload()
              } else {
                // Or the modal would lead here again the next time.
                forgetModal()
                window.location.replace(onThisOrigin(url))
              }
            }

            finish(request)
            request.arrive(false)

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
      // Inertia is about to report the error, for which it has the answer already, and then shows
      // the page in it, such as the error page of the app. That would replace the modal as well.
      onHttpException: () => {
        request.failure.data = samePage(request)
      },
      onBeforeUpdate: (nextPage) => {
        nextPage.component = request.arrivedComponent ?? nextPage.component
        finish(request)
      },
      onFinish: ({ cancelled, interrupted }) => {
        request.arrive(request.arrivedComponent && !cancelled && !interrupted)

        if (!request.isDirect && !cancelled && !interrupted && isWaitingFor(request)) {
          return forgetRefresh()
        }

        finish(request)

        if (request.isDirect && request.arrivedComponent) {
          scrollBackTo(positions)
        }
      },
    })
  }

  const update = () => {
    if (isFirstPage || isLeaving()) {
      return
    }

    const needed = neededPage(currentPage())

    if (loading && !isSamePage(loading, needed)) {
      loading.cancel()
      finish(loading)
    }

    if (needed && !loading) {
      load(needed)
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

    /**
     * Whether the modal can close to the page of the URL without loading that again. This waits
     * for the page when it is on its way, which may be another one after a redirect. When it is
     * there already, `keep` tells whether it may show as it is.
     */
    canCloseTo: async (url, keep) => {
      const isThere = loading
        ? isSameURL(url, loading.url) && await loading.arrival
        : keep && isSameURL(url, backdropURL(currentPage()))

      return isThere && !needsPage(currentPage())
    },

    /**
     * Tell that the page that is on its way may miss a change, such as by a form in the modal.
     */
    outdate: () => loading?.arrive(false),
  }
}
