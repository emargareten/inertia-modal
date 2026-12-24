import { backdropURL, isModalPath, moveBackdrop, valueAt } from './backdrop.js'
import { awaitedURL, needsPage } from './backdropLoader.js'
import { BACKDROP_HEADER, CLOSE_HEADER, MERGE_INTENT_HEADER } from './modalHeaders.js'
import { hasErrors } from './preserveOptions.js'
import { copyValues, hasSameValues, isSameURL } from './url.js'

const LOADED = Symbol('loaded')

/**
 * Remember which props a response has itself, before the ones on the screen are added.
 */
export const rememberLoaded = (response, props) => Object.assign(response, { [LOADED]: props })

const pick = ({ only, except, reset }, belongs) => ({
  only: only.filter(belongs),
  except: except.filter(belongs),
  reset: reset.filter(belongs),
})

const namesOf = ({ only, reset }) => [...new Set([...only, ...reset])]

const namesProps = (visit) => namesOf(visit).length > 0

/**
 * What a partial visit asks for of the page behind the modal, and of the modal itself.
 */
const splitVisit = (visit) => {
  const ofPage = pick(visit, (name) => !isModalPath(name))
  const ofModal = pick(visit, isModalPath)

  if (namesProps(visit)) {
    return { ofPage: namesProps(ofPage) && ofPage, ofModal: namesProps(ofModal) && ofModal }
  }

  // This asks for everything of the page, and for nothing of the modal.
  if (visit.except.includes('_modal')) {
    return { ofPage: { ...ofPage, except: ['_modal', ...ofPage.except] }, ofModal: false }
  }

  return { ofPage: ofPage.except.length > 0 && ofPage, ofModal: ofModal.except.length > 0 && ofModal }
}

/**
 * The parameters with the page that `<InfiniteScroll>` asks for. The URL of the modal may
 * already have the same parameter with the same value, for a list in the modal itself.
 */
const scrollParameters = (visit, page) => visit.headers[MERGE_INTENT_HEADER]
  ? visit.only.map((name) => page.scrollProps?.[name]?.pageName)
  : []

/**
 * The URL to load props of the page behind the modal from. Visits like `router.reload()` go
 * to the URL of the modal, so apply the changes that the visit makes to its parameters to
 * the URL of the page, such as a new filter or the next page of `<InfiniteScroll>`.
 */
export const urlOfBackdrop = (visit, page, currentURL) => {
  const url = new URL(backdropURL(page), currentURL)
  const current = new URL(currentURL)
  const pages = scrollParameters(visit, page)

  for (const name of new Set([...current.searchParams.keys(), ...visit.url.searchParams.keys()])) {
    const isUnchanged = hasSameValues(visit.url, current, name) && !pages.includes(name)
    const isRemoved = !visit.url.searchParams.has(name)

    // A parameter that is removed can also be one of the modal itself, which the page does
    // not have or has with another value.
    if (isUnchanged || (isRemoved && !hasSameValues(url, current, name))) {
      continue
    }

    copyValues(url, visit.url, name)
  }

  return url.href
}

/**
 * The URL of the modal after the page behind it moved to another URL, such as with a filter.
 * It only changes when it has the same parameter. A visit that goes back to the value in the
 * URL of the modal would otherwise look the same as one without data.
 */
export const followBackdrop = (modalURL, from, to) => {
  const [url, before, after] = [modalURL, from, to].map((href) => new URL(href, window.location.href))
  const changed = [...new Set(url.searchParams.keys())].filter((name) => !hasSameValues(before, after, name))

  changed.forEach((name) => copyValues(url, after, name))

  return changed.length > 0 ? `${url.pathname}${url.search}${url.hash}` : modalURL
}

/**
 * Whether the visit loads the modal on the screen again, or a part of it or the page behind it,
 * unlike one that closes the modal or leads to another one.
 */
const isReload = (visit, page, currentURL) => {
  if (!page?.props._modal || !backdropURL(page) || visit.prefetch || visit.method !== 'get' || visit.headers[CLOSE_HEADER]) {
    return false
  }

  const current = new URL(currentURL)
  const backdrop = new URL(backdropURL(page), currentURL)

  if (visit.url.pathname !== current.pathname) {
    return false
  }

  // `<InfiniteScroll>` and the package itself only load a list again.
  if (backdrop.pathname !== current.pathname || visit.headers[BACKDROP_HEADER] || visit.headers[MERGE_INTENT_HEADER]) {
    return true
  }

  // Only its parameters tell the modal apart from its page, such as `/users?edit=1`.
  return (!isSameURL(visit.url, backdrop) || isSameURL(current, backdrop))
    && [...current.searchParams.keys()].every((name) => backdrop.searchParams.has(name) || hasSameValues(visit.url, current, name))
}

/**
 * Where a visit finds the page behind the modal that it is for. What the modal asks for while
 * another page is about to show there is for that page. The page on the screen still loads its
 * own deferred props and lists.
 */
const awaitedBy = (visit, page) => visit.deferredProps || visit.headers[BACKDROP_HEADER] || visit.headers[MERGE_INTENT_HEADER]
  ? undefined
  : awaitedURL(page)

/**
 * The modal, now that the page to show behind it loads from another URL.
 */
const moveAwaited = (modal, url) => modal.refresh?.url
  ? { ...modal, refresh: { ...modal.refresh, url } }
  : moveBackdrop({ props: { _modal: modal } }, url)

// The part of a visit that is for the page behind the modal, next to a part for the modal.
const PAGE_PART = Symbol('page part')

// Where a visit has the page behind the modal load from, while that is still on its way.
const PAGE_URL = Symbol('page url')

/**
 * Loads props of the page behind a modal from the URL of that page, since the response of a
 * modal only has the modal. Inertia requests them from the URL in the address bar, which is
 * the one of the modal.
 */
export const createPageProps = ({ router, page: currentPage }) => {
  // What a visit asks for of the page, by the page that Inertia makes of its response.
  const askedOfPage = new WeakMap()

  // What visits asked for, while the responses of the modal left it out.
  const missing = []

  // The parts of visits for the page that are loading.
  const loadingParts = new Set()

  /**
   * Load a part of the page next to a visit, without what that visit already takes care of.
   */
  const load = (url, options) => router.visit(url, {
    ...options,
    async: true,
    preserveScroll: true,
    preserveState: true,
    preserveErrors: true,
    // Keeps the flash data of the page, without firing its event again.
    deferredProps: true,
  })

  const loadMissing = () => {
    // The page may have been requested before the visit changed something, so load these after it.
    if (needsPage(currentPage())) {
      return
    }

    const { props } = currentPage()
    const isMissing = (name) => valueAt(props, name) === undefined

    for (const { loadsPage, ...asked } of missing.splice(0)) {
      // The page that loaded with the data of the visit only leaves out some, such as optional props.
      const options = loadsPage ? { ...asked, only: asked.only.filter(isMissing), reset: asked.reset.filter(isMissing) } : asked

      // Without a modal, the page was loaded from its own URL.
      if (props._modal && (!loadsPage || namesProps(options))) {
        load(window.location.href, {
          ...options,
          // Another modal opened over the page in the meantime. Its visit is about to succeed.
          onCancel: () => missing.push(options),
        })
      }
    }
  }

  const loadPart = (part) => load(part.url, {
    ...part.options,
    onCancelToken: ({ cancel }) => {
      part.cancel = cancel
    },
    onStart: (visit) => {
      part.sentTo = visit.headers[BACKDROP_HEADER]?.url
      loadingParts.add(part)
    },
    onFinish: () => loadingParts.delete(part),
  })

  /**
   * Cancel the parts that the visit loads with other data, such as the next filter, or an
   * earlier answer could arrive after the one to this visit. The app can only cancel the visit
   * that such a part belongs to until that one has its own answer.
   */
  const cancelOutdatedParts = (visit) => {
    const names = namesOf(visit)

    for (const part of loadingParts) {
      const partNames = namesOf(part.options)

      if (part.sentTo !== visit.headers[BACKDROP_HEADER].url && partNames.length > 0 && partNames.every((name) => names.includes(name))) {
        part.cancel()
      }
    }
  }

  // Let the callbacks of the visit run first.
  router.on('success', () => queueMicrotask(loadMissing))

  // Not before the visit starts, since the app may still refuse it.
  router.on('start', ({ detail: { visit } }) => {
    if (visit.headers[BACKDROP_HEADER]) {
      cancelOutdatedParts(visit)
    }

    if (visit[PAGE_PART]) {
      loadPart(visit[PAGE_PART])
    }

    if (visit[PAGE_URL]) {
      router.replaceProp('_modal', (modal) => moveAwaited(modal, visit[PAGE_URL]))
    }
  })

  router.on('finish', ({ detail: { visit } }) => {
    if (visit.cancelled || visit.interrupted) {
      visit[PAGE_PART]?.cancel?.()
    }
  })

  return {
    /**
     * Send a visit to where its props come from. May return a function to call with the page
     * that Inertia makes of the response.
     */
    request(visit) {
      const shown = currentPage()
      const awaited = awaitedBy(visit, shown)
      const page = awaited === undefined
        ? shown
        : { ...shown, props: { ...shown.props, _modal: { ...shown.props._modal, backdropURL: awaited } } }
      const currentURL = window.location.href
      const { [BACKDROP_HEADER]: given, ...headers } = visit.headers
      const { ofPage, ofModal } = splitVisit(visit)
      const reloads = isReload(visit, page, currentURL)

      // Inertia follows a redirect to a URL with a fragment by a visit with all options of the
      // one that led there, which already went to the page.
      const isRedirected = given?.visitedURL !== undefined && given.visitedURL !== visit.url.href
      const givenURL = typeof given === 'string' ? given : undefined

      visit.headers = headers
      delete visit[PAGE_PART]
      delete visit[PAGE_URL]

      if (!ofPage || isRedirected) {
        return
      }

      if (reloads && awaited !== undefined) {
        const url = urlOfBackdrop(visit, page, currentURL)

        // The page loads again with the data of the visit, such as a filter. That stays out of
        // the URL of the modal, unless the visit is for the modal as well.
        if (!isSameURL(url, backdropURL(page))) {
          visit[PAGE_URL] = url
          visit.url = ofModal ? visit.url : new URL(followBackdrop(currentURL, backdropURL(page), url), currentURL)

          return (nextPage) => askedOfPage.set(nextPage, { ...ofPage, loadsPage: true })
        }
      }

      // Load what the response leaves out after it, for a visit that is only sent once, such as
      // a form. Also while the page is still on its way, which may have older data.
      if (!reloads || awaited !== undefined) {
        return (nextPage) => askedOfPage.set(nextPage, ofPage)
      }

      if (ofModal) {
        const { preserveUrl, replace, showProgress } = visit

        visit[PAGE_PART] = { url: visit.url.href, options: { ...ofPage, headers, preserveUrl, replace, showProgress } }
        Object.assign(visit, ofModal)

        return
      }

      const keepsPage = (nextPage) => nextPage.component === currentPage().component

      visit.headers = {
        ...headers,
        [BACKDROP_HEADER]: {
          url: givenURL ?? urlOfBackdrop(visit, page, currentURL),
          requestedAt: backdropURL(page),
          openedOver: page.props._modal.openedOver,
          visitedURL: visit.url.href,
          // `<InfiniteScroll>` leaves the URL alone, for example.
          preserveUrl: visit.preserveUrl || givenURL !== undefined,
        },
      }
      visit.preserveScroll ||= keepsPage
      visit.preserveState ||= keepsPage
    },

    /**
     * Whether the page behind the modal gets the URL that a part of it was loaded from. Like on
     * any page, later reloads only keep the data of a visit when it became a part of the URL.
     */
    movesPage: ({ url, requestedAt, preserveUrl }) => !preserveUrl
      // A visit without data, such as for a slow deferred prop, says nothing about a filter
      // that was applied since.
      && (!isSameURL(url, requestedAt) || isSameURL(backdropURL(currentPage()), requestedAt)),

    /**
     * Look for props that the visit asked for, while the response of the modal leaves them
     * out. With validation errors, nothing has changed. A shared prop counts as loaded, also
     * when the page adds something to it: it may have a flash message, which is only sent once.
     */
    update(nextPage) {
      const loaded = nextPage[LOADED]
      const asked = askedOfPage.get(nextPage)

      delete nextPage[LOADED]

      if (!loaded || !asked || hasErrors(nextPage)) {
        return
      }

      const isMissing = (name) => valueAt(loaded, name) === undefined
      const leftOut = { ...asked, only: asked.only.filter(isMissing), reset: asked.reset.filter(isMissing) }

      // A poll may ask for the same props again, before the page is there.
      const isKnown = missing.some((options) => JSON.stringify(options) === JSON.stringify(leftOut))

      if (!isKnown && (namesProps(asked) ? namesProps(leftOut) : asked.except.includes('_modal'))) {
        missing.push(leftOut)
      }
    },
  }
}
