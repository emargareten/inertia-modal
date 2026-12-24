import { backdropURL, leftOutBy, valueAt } from './backdrop.js'
import { BACKDROP_HEADER, MERGE_INTENT_HEADER } from './modalHeaders.js'
import { partLoadedFrom } from './pageRequests.js'
import { hasErrors } from './preserveOptions.js'

const dataKey = (name) => `inertia:infinite-scroll-data:${name}`
const elementsKey = (name) => `inertia:infinite-scroll-elements:${name}`

// Otherwise an app that keeps changing a list, such as a busy chat, would keep loading it.
const MAX_RESTARTS = 3

// Otherwise a server that keeps sending the same items would be asked for the next page forever.
const MAX_REPEATS = 3

const setValueAt = (props, path, value) => {
  const [key, ...rest] = path.split('.')

  rest.length > 0 ? setValueAt(props[key], rest.join('.'), value) : props[key] = value
}

/**
 * The path of the items of a list. The server lists it as a prop to merge, such as
 * `users.data` for `users`.
 */
const itemsPath = (page, name) => [...page.mergeProps ?? [], ...page.prependProps ?? []]
  .find((path) => path === name || path.startsWith(`${name}.`))

const itemsAt = (page, path) => valueAt(page.props, path) ?? []

const isSameList = (items, otherItems) => items.length === otherItems.length
  && items.every((item, index) => item === otherItems[index])

/**
 * Tells pages apart, not counting the modal over them.
 */
const pageId = (page) => {
  const url = partLoadedFrom(page) ?? leftOutBy(page.props._modal) ?? backdropURL(page)
  const { pathname } = new URL(url, window.location.href)

  return JSON.stringify([page.component, pathname])
}

/**
 * Tells the lists of a page apart by the rest of its URL, such as a filter, in any order,
 * since the server may sort the parameters. The URL may also have the pages that are on the
 * screen, which `<InfiniteScroll>` changes while the user scrolls.
 */
const listId = (page, scrollProps) => {
  const url = new URL(backdropURL(page), window.location.href)

  Object.values(scrollProps).forEach(({ pageName }) => url.searchParams.delete(pageName))
  url.searchParams.sort()

  return JSON.stringify([page.component, url.pathname, url.search])
}

/**
 * Have `<InfiniteScroll>` start over from the response, or it would continue after the
 * pages it had loaded before. The same goes for what it remembers for when the user comes
 * back to the history entry.
 */
const startOver = (nextPage, name) => {
  nextPage.scrollProps[name] = { ...nextPage.scrollProps[name], reset: true }
  nextPage.rememberedState = Object.fromEntries(
    Object.entries(nextPage.rememberedState ?? {}).filter(([key]) => key !== dataKey(name) && key !== elementsKey(name)),
  )
}

const keepList = (page, nextPage, name) => {
  setValueAt(nextPage.props, name, valueAt(page.props, name))
  nextPage.scrollProps[name] = page.scrollProps[name]
}

/**
 * Whether Inertia added the items of a response to those on the screen. Only then are any of
 * the same objects still there. Plain values can also be on another page of the list, but
 * not all of them.
 */
const isAddedTo = (shown, items) => {
  const present = new Set(items)
  const isObject = (item) => typeof item === 'object' && item !== null

  return shown.some((item) => isObject(item) && present.has(item))
    || (shown.length > 0 && shown.every((item) => present.has(item)))
}

/**
 * The side of the list on the screen that the fresh one still misses. The page before the
 * first one tells where the list starts. Where it ends follows from the number of items,
 * since cursors change with the items.
 */
const missingSide = ({ items, scrollProp, repeats }, page, { name, path }) => {
  if (items.length >= itemsAt(page, path).length || repeats >= MAX_REPEATS) {
    return
  }

  if (scrollProp.previousPage && scrollProp.previousPage !== page.scrollProps?.[name]?.previousPage) {
    return 'previousPage'
  }

  return scrollProp.nextPage ? 'nextPage' : undefined
}

/**
 * Add the items of a page to a list like Inertia does. With `matchOn()`, an item that is
 * already in the list is replaced by the newer one. Items without the property are never
 * the same.
 */
const mergeItems = (items, incoming, side, matchOn) => {
  const idOf = (item) => item?.[matchOn]
  const isIn = (ids, item) => idOf(item) !== undefined && ids.has(idOf(item))
  const newer = new Map(incoming.map((item) => [idOf(item), item]))

  if (side === 'previousPage') {
    return [...incoming, ...items.filter((item) => !isIn(newer, item))]
  }

  const known = new Set(items.map(idOf))

  return [
    ...items.map((item) => isIn(newer, item) ? newer.get(idOf(item)) : item),
    ...incoming.filter((item) => !isIn(known, item)),
  ]
}

/**
 * The fresh list together with the page of it that a response has.
 */
const addPage = ({ fresh, name, path, matchOn }, side, response) => {
  const incoming = itemsAt(response, path)
  const scrollProp = response.scrollProps[name]

  if (!fresh) {
    return { items: incoming, scrollProp }
  }

  const items = mergeItems(fresh.items, incoming, side, matchOn)

  return {
    items,
    // The response tells what comes before and after its own page of the list. An empty page
    // is the end of the list, whatever the server says comes after it.
    scrollProp: {
      ...fresh.scrollProp,
      currentPage: scrollProp.currentPage,
      [side]: incoming.length > 0 ? scrollProp[side] : null,
    },
    // How many pages in a row only had items that are already in the list, which happens when
    // the items move to a later page in between.
    repeats: items.length > fresh.items.length ? 0 : (fresh.repeats ?? 0) + 1,
  }
}

const showList = ({ name, path }, { items, scrollProp }, nextPage) => {
  const { previousPage, nextPage: following, currentPage } = scrollProp

  setValueAt(nextPage.props, path, items)
  nextPage.scrollProps[name] = { ...scrollProp, reset: true }
  nextPage.rememberedState = {
    ...nextPage.rememberedState,
    [dataKey(name)]: { previousPage, nextPage: following, lastLoadedPage: currentPage, requestCount: 0 },
  }
}

/**
 * What it takes to load the whole list again, starting with the page of it that the
 * response has, or nothing when there is no other page to load.
 */
const planRefresh = (page, nextPage, name) => {
  const path = itemsPath(nextPage, name)
  const scrollProp = nextPage.scrollProps[name]

  // Inertia only carries the remembered state over when the page keeps its state. A page that
  // starts from scratch only needs the first page of its lists.
  if (!path || !Array.isArray(valueAt(nextPage.props, path)) || !page.scrollProps?.[name] || !nextPage.rememberedState
    || listId(page, nextPage.scrollProps) !== listId(nextPage, nextPage.scrollProps)) {
    return
  }

  // The property that `matchOn()` tells items apart by, such as `users.data.id`.
  const matchOn = nextPage.matchPropsOn?.find((match) => match.slice(0, match.lastIndexOf('.')) === path)

  const refresh = {
    name,
    path,
    matchOn: matchOn?.slice(path.length + 1),
    pageId: pageId(nextPage),
    pageName: scrollProp.pageName,
    firstPage: scrollProp.currentPage,
    fresh: { items: valueAt(nextPage.props, path), scrollProp },
    // The items on the screen, to tell when the app changes them.
    shown: itemsAt(page, path),
    restarts: 0,
  }

  return missingSide(refresh.fresh, page, refresh) && refresh
}

/**
 * Closing a modal loads the page beneath it again, which only brings one page of a list
 * with `<InfiniteScroll>`. This keeps the whole list on the screen, loads its other pages
 * again as well, and then shows the fresh list at once.
 */
export const createInfiniteScroll = ({ router, page: currentPage }) => {
  // The lists that are loading again, by the name of their prop.
  const refreshes = new Map()

  // How many pages `<InfiniteScroll>` is loading, by the name of the list.
  const scrolling = new Map()

  const countScrolling = (visit, change) => {
    if (visit.headers[MERGE_INTENT_HEADER]) {
      visit.only.forEach((name) => scrolling.set(name, (scrolling.get(name) ?? 0) + change))
    }
  }

  /**
   * Whether `<InfiniteScroll>` can start over with the fresh list. While it is loading a page,
   * it would forget about that and load the page twice. While the page has validation errors,
   * it would not notice the new list, since Inertia then fires no `success` event.
   */
  const canStartOver = (name, page) => !scrolling.get(name) && !hasErrors(page)

  // Another modal over the list may have closed since, or the user may have left the page.
  const isWanted = (refresh) => refreshes.get(refresh.name) === refresh && pageId(currentPage()) === refresh.pageId

  const forget = (refresh) => {
    if (refreshes.get(refresh.name) === refresh) {
      refreshes.delete(refresh.name)
    }
  }

  /**
   * Start again when the app changed the list on the screen, such as with `replaceProp()`,
   * since the items that were loaded before may be older than that.
   */
  const restartWhenChanged = (refresh) => {
    const items = itemsAt(currentPage(), refresh.path)

    if (isSameList(items, refresh.shown)) {
      return false
    }

    refresh.shown = items
    refresh.fresh = undefined

    if (++refresh.restarts > MAX_RESTARTS) {
      forget(refresh)
    }

    return true
  }

  /**
   * Take a response with a page of the list, before it is on the screen. The list on the
   * screen stays until the fresh one is complete.
   */
  const receive = (refresh, side, nextPage) => {
    const { name } = refresh
    const page = currentPage()

    if (isWanted(refresh) && !restartWhenChanged(refresh)) {
      const fresh = addPage(refresh, side, nextPage)

      if (missingSide(fresh, page, refresh)) {
        refresh.fresh = fresh
      } else if (canStartOver(name, nextPage)) {
        forget(refresh)

        return showList(refresh, fresh, nextPage)
      }

      // Otherwise load this page again later, so that the fresh list also gets the page that
      // `<InfiniteScroll>` adds in the meantime.
    }

    if (page.scrollProps?.[name]) {
      keepList(page, nextPage, name)
    }
  }

  /**
   * Where to load a page of the list from when another modal is open by now. The URL of that
   * modal may have the same parameter for its own page.
   */
  const backdropHeaders = (pageName, value) => {
    const page = currentPage()

    if (!page.props._modal) {
      return {}
    }

    const url = new URL(backdropURL(page), window.location.href)

    url.searchParams.set(pageName, value)

    return { [BACKDROP_HEADER]: url.href }
  }

  const load = (refresh) => {
    const { name, pageName, firstPage } = refresh
    const side = refresh.fresh && missingSide(refresh.fresh, currentPage(), refresh)
    const url = window.location.href
    let started = false
    let received = false

    if (!side) {
      refresh.fresh = undefined
    }

    const pageToLoad = side ? refresh.fresh.scrollProp[side] : firstPage

    refresh.isLoading = true

    router.reload({
      data: { [pageName]: pageToLoad },
      headers: backdropHeaders(pageName, pageToLoad),
      only: [name],
      reset: [name],
      replace: true,
      preserveErrors: true,
      // Keeps the flash data of the page, without firing its event again.
      deferredProps: true,
      onStart: () => {
        started = true
      },
      onBeforeUpdate: (nextPage) => {
        const page = currentPage()

        // The server may respond with another page, such as an error or a login page.
        if (pageId(nextPage) !== pageId(page)) {
          return forget(refresh)
        }

        // The URL stays the same. `preserveUrl` does that as well, but Inertia then leaves the
        // browser history alone, and going back to this page would show the old list.
        nextPage.url = page.url

        // The response has no list.
        if (nextPage.scrollProps?.[name] === page.scrollProps?.[name]) {
          return forget(refresh)
        }

        receive(refresh, side, nextPage)
        received = true
      },
      onFinish: ({ cancelled }) => {
        refresh.isLoading = false

        // Inertia ignores the response when another modal opened in the meantime.
        if (received || window.location.href !== url) {
          continueLoading(refresh)
        } else if (!cancelled) {
          forget(refresh)
        }
      },
    })

    // The app refused the visit, such as with a `before` listener. Inertia reports nothing
    // then, so try again after the next visit.
    if (!started) {
      refresh.isLoading = false
    }
  }

  const continueLoading = (refresh) => {
    if (!isWanted(refresh)) {
      return forget(refresh)
    }

    if (canStartOver(refresh.name, currentPage())) {
      load(refresh)
    }
  }

  router.on('start', ({ detail: { visit } }) => countScrolling(visit, 1))

  // Starts once the modal has closed. Another visit cancels the request for a list, such as
  // one that opens the next modal, so this also carries on after that visit.
  router.on('finish', ({ detail: { visit } }) => {
    countScrolling(visit, -1)

    for (const refresh of [...refreshes.values()]) {
      if (!refresh.isLoading) {
        continueLoading(refresh)
      }
    }
  })

  const refreshList = (page, nextPage, name) => {
    const refresh = planRefresh(page, nextPage, name)

    if (refresh) {
      refreshes.set(name, refresh)
      keepList(page, nextPage, name)
    } else {
      refreshes.delete(name)
      startOver(nextPage, name)
    }
  }

  /**
   * Follow a response that has a list. When it adds a page to the list on the screen, the
   * metadata only tells what comes before and after that page. Have it tell that of the whole
   * list instead.
   */
  const followList = (page, nextPage, name) => {
    const path = itemsPath(nextPage, name)
    const shown = path ? itemsAt(page, path) : []
    const items = path ? itemsAt(nextPage, path) : []
    const refresh = refreshes.get(name)

    // The response replaces the list, such as with a filter.
    if (!page.scrollProps?.[name] || !isAddedTo(shown, items)) {
      refreshes.delete(name)

      return
    }

    const { previousPage, nextPage: following } = page.scrollProps[name]

    nextPage.scrollProps[name] = {
      ...nextPage.scrollProps[name],
      ...(nextPage.prependProps?.includes(path) ? { nextPage: following } : { previousPage }),
    }

    if (refresh && isSameList(shown, refresh.shown)) {
      refresh.shown = items
    }
  }

  return {
    /**
     * Prepare the lists of a page before it is on the screen. `loadsAgain` tells whether it is
     * the page behind a modal, which loads again when the modal closes or asks for that.
     */
    update(page, nextPage, loadsAgain) {
      for (const [name, scrollProp] of Object.entries(nextPage.scrollProps ?? {})) {
        const shown = page.scrollProps?.[name]

        // A partial response leaves out what it did not load again.
        if (scrollProp !== shown) {
          loadsAgain ? refreshList(page, nextPage, name) : followList(page, nextPage, name)
        }

        // A list starts over once, not with every response that comes after. With validation
        // errors, `<InfiniteScroll>` did not notice yet that it should.
        if (shown?.reset && nextPage.scrollProps[name] === shown && !hasErrors(page)) {
          nextPage.scrollProps[name] = { ...shown, reset: false }
        }
      }
    },
  }
}
