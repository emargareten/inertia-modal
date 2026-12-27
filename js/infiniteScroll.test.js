import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { UNANSWERED, origin, server, settle, tab } from './testing/browser.js'
import { createApp } from './testing/renderer.js'

// Closing a modal over a list that loaded several pages with `<InfiniteScroll>`. Runs the
// package inside a real Inertia app, where only the browser and the server are faked.
const { createInertiaApp, router } = await import('@inertiajs/vue3')
const { useInfiniteScroll } = await import('@inertiajs/core')
const { h } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

const home = `${origin}/`
const list = `${origin}/items`
const PER_PAGE = 2

// What the server has.
let items
let count
let matchOn

const relative = (url) => url.replace(origin, '')

/**
 * Answers like a page with `Inertia::scroll(fn () => Item::paginate(2))`.
 */
const listPage = ({ url, headers }) => {
  const { pathname, search, searchParams } = new URL(url)
  const page = Number(searchParams.get('page') ?? 1)
  const status = searchParams.get('status')
  const matching = items.filter((item) => !status || item.status === status)
  const start = (page - 1) * PER_PAGE
  const isReset = Boolean(headers['x-inertia-reset'])
  const mergeKey = headers['x-inertia-infinite-scroll-merge-intent'] === 'prepend' ? 'prependProps' : 'mergeProps'
  const only = headers['x-inertia-partial-data']?.split(',')

  if (only && !only.includes('items')) {
    return { component: 'Items/Index', props: { errors: {}, count }, url: pathname + search, version: null }
  }

  return {
    component: 'Items/Index',
    props: { errors: {}, count, items: { data: matching.slice(start, start + PER_PAGE), total: matching.length } },
    ...(isReset ? {} : { [mergeKey]: ['items.data'], ...(matchOn ? { matchPropsOn: ['items.data.id'] } : {}) }),
    scrollProps: {
      items: {
        pageName: 'page',
        previousPage: page > 1 ? page - 1 : null,
        nextPage: start + PER_PAGE < matching.length ? page + 1 : null,
        currentPage: page,
        reset: isReset,
      },
    },
    url: pathname + search,
    version: null,
  }
}

const modalPage = ({ url, headers }) => ({
  header: 'x-inertia-modal',
  component: 'Items/Show',
  props: {
    errors: {},
    _modal: {
      component: 'Items/Show',
      baseUrl: `${origin}/base`,
      props: {},
    },
  },
  url: relative(url),
  version: null,
})

const respond = (request) => {
  if (request.url === home) {
    return { component: 'Home', props: { errors: {} }, url: '/', version: null }
  }

  return new URL(request.url).pathname === '/items' ? listPage(request) : modalPage(request)
}

items = [{ id: 1 }]
server.respond = respond

let app

const component = { render: () => null }

// Set this to a promise to have Inertia wait with the next page, like for a component that
// still has to load.
let componentLoads

await createInertiaApp({
  page: listPage({ url: list, headers: {} }),
  progress: false,
  resolve: () => componentLoads?.then(() => component) ?? component,
  setup({ App, props, plugin }) {
    app = createApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal, { resolve: () => component })

    app.mount({})
  },
})

const currentPage = () => app.config.globalProperties.$page
const shownIds = () => currentPage().props.items.data.map(({ id }) => id)
const shownTitles = () => currentPage().props.items.data.map(({ title }) => title)
const requestedPages = () => server.requests
  .filter(({ headers }) => headers['x-inertia-partial-data']?.includes('items'))
  .map(({ url }) => Number(new URL(url).searchParams.get('page')))

const visit = async (url, options = {}) => {
  router.visit(url, options)
  await settle()
}

const openModal = (id = 1) => visit(`${origin}/items/${id}`)

// What `<InfiniteScroll>` runs on, for a list without elements.
let infiniteScroll

const unmountList = () => infiniteScroll?.flush()

const mountList = () => {
  const noop = () => {}

  unmountList()
  infiniteScroll = useInfiniteScroll({
    getPropName: () => 'items',
    getItemsElement: () => ({ children: [], childNodes: [], querySelectorAll: () => [] }),
    getScrollableParent: () => null,
    inReverseMode: () => false,
    shouldPreserveUrl: () => true,
    onBeforePreviousRequest: noop,
    onBeforeNextRequest: noop,
    onCompletePreviousRequest: noop,
    onCompleteNextRequest: noop,
    onDataReset: noop,
  })
}

/** Scrolls to the end or the start of the list, which loads the next or the previous page. */
const scrollDown = () => infiniteScroll.dataManager.fetchNext()
const scrollUp = () => infiniteScroll.dataManager.fetchPrevious()

const loadNext = async (pages = 1) => {
  for (let page = 0; page < pages; page++) {
    scrollDown()
    await settle()
  }
}

const isRefresh = ({ headers }) => Boolean(headers['x-inertia-reset'])

/** The lists that were on the screen while running the callback, each one once. */
const watchList = async (callback) => {
  const shown = [shownIds()]
  const stop = router.on('success', () => {
    if (shownIds().join() !== shown.at(-1).join()) {
      shown.push(shownIds())
    }
  })

  await callback()
  stop()

  return shown
}

const close = async (options) => {
  useModal().leave(options)
  await settle()
}

const renameItems = () => {
  items = items.map((item) => ({ ...item, title: `New ${item.id}` }))
}

const newTitles = (...ids) => ids.map((id) => `New ${id}`)

const makeItems = (amount) => Array.from({ length: amount }, (_, index) => ({
  id: index + 1, title: `Item ${index + 1}`, status: index % 2 ? 'done' : 'open',
}))

beforeEach(async () => {
  items = makeItems(10)
  count = 1
  matchOn = false
  server.respond = respond
  router.flushAll()
  unmountList()
  await settle()
  await visit(home)
  await visit(list)
  mountList()

  server.requests = []
})

test('a list keeps all its pages when a modal over it closes', async () => {
  await loadNext(2)
  await openModal()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])

  renameItems()
  count = 2
  server.requests = []

  const shown = await watchList(close)

  assert.deepEqual(shown, [[1, 2, 3, 4, 5, 6]])
  assert.deepEqual(requestedPages(), [2, 3])
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
  assert.equal(currentPage().props.count, 2)
  assert.equal(tab.url, list)

  // `<InfiniteScroll>` continues after the pages that are on the screen.
  const { previousPage, nextPage, reset } = currentPage().scrollProps.items

  assert.deepEqual({ previousPage, nextPage, reset }, { previousPage: null, nextPage: 4, reset: true })
  assert.equal(router.restore('inertia:infinite-scroll-data:items').nextPage, 4)
})

test('a list keeps all its pages when the modal over it loads the page again', async () => {
  const refreshing = (request) => {
    const response = respond(request)

    if (response.component === 'Items/Show') {
      response.props._modal.refreshPage = true
    }

    return response
  }

  await loadNext(2)
  renameItems()
  count = 2
  server.respond = refreshing
  server.requests = []

  const shown = await watchList(openModal)

  assert.deepEqual(shown, [[1, 2, 3, 4, 5, 6]])
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
  assert.equal(currentPage().props.count, 2)
  assert.equal(currentPage().props._modal.component, 'Items/Show')
  assert.equal(tab.url, `${origin}/items/1`)
  assert.deepEqual(server.requests.map(({ url }) => relative(url)), ['/items/1', '/items', '/items?page=2', '/items?page=3'])

  // It continues after the pages that are on the screen.
  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('the rest of the page is fresh before the list is', async () => {
  await loadNext()
  await openModal()

  count = 2
  server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
  await close()

  assert.equal(currentPage().props.count, 2)
  assert.deepEqual(shownIds(), [1, 2, 3, 4])

  router.cancelAll()
})

test('items that were added or deleted while the modal was open show in the fresh list', async () => {
  await loadNext(2)
  await openModal()

  items = [{ id: 11 }, ...items.filter(({ id }) => id !== 3)]

  assert.deepEqual(await watchList(close), [[1, 2, 3, 4, 5, 6], [11, 1, 2, 4, 5, 6]])
})

test('a list that became shorter ends where the server says', async () => {
  await loadNext(2)
  await openModal()

  items = items.slice(0, 3)
  await close()

  assert.deepEqual(shownIds(), [1, 2, 3])
  assert.equal(currentPage().scrollProps.items.nextPage, null)
  assert.deepEqual(requestedPages().slice(-1), [2])
})

test('an empty page ends the list, also when the server says that more follows', async () => {
  await loadNext(2)
  await openModal()

  items = items.slice(0, 2)
  server.requests = []
  server.respond = (request) => {
    const response = respond(request)

    response.scrollProps.items.nextPage = 2

    return response
  }

  await close()

  assert.deepEqual(shownIds(), [1, 2])
  assert.deepEqual(requestedPages(), [2])
})

test('closing the next modal takes over from a refresh that is still running', async () => {
  await loadNext()
  await openModal()

  server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
  await close()
  await openModal(2)

  renameItems()
  server.respond = respond
  await close()

  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4))
})

test('a deferred list loads like any other deferred prop', async () => {
  await loadNext()
  await openModal()

  server.respond = (request) => {
    const response = respond(request)

    delete response.props.items

    return response
  }

  await close()

  assert.equal(currentPage().scrollProps.items.reset, true)
  assert.equal(currentPage().props.items, undefined)
})

test('the pages before and after the one in the URL are loaded again', async (t) => {
  const { requestAnimationFrame } = window

  t.after(() => Object.assign(window, { requestAnimationFrame }))

  await visit(`${list}?page=4`)
  mountList()
  await loadNext()

  // `<InfiniteScroll>` saves which pages it loaded once the browser has drawn them, so what
  // it remembers is behind until then.
  window.requestAnimationFrame = () => {}
  scrollUp()
  await settle()
  scrollUp()
  await settle()
  await openModal()

  assert.deepEqual(shownIds(), [3, 4, 5, 6, 7, 8, 9, 10])

  server.requests = []

  assert.deepEqual(await watchList(close), [[3, 4, 5, 6, 7, 8, 9, 10]])
  assert.deepEqual(requestedPages(), [3, 2, 5])

  const { previousPage, nextPage } = currentPage().scrollProps.items

  assert.deepEqual({ previousPage, nextPage }, { previousPage: 1, nextPage: null })
})

test('a page that loads while the list is refreshing is kept, and loads once', async (t) => {
  await loadNext()
  await openModal()
  renameItems()

  let answerNextPage

  server.requests = []
  server.respond = (request) => {
    if (isRefresh(request) || new URL(request.url).searchParams.get('page') !== '3') {
      return respond(request)
    }

    return new Promise((resolve) => {
      answerNextPage = () => resolve(respond(request))
    })
  }

  // The user scrolls to the end while the list loads again, and stays there.
  const stopScrolling = [
    router.on('start', ({ detail: { visit } }) => visit.reset.length > 0 && scrollDown()),
    router.on('success', scrollDown),
  ]

  t.after(() => stopScrolling.forEach((stop) => stop()))
  await close()

  assert.equal(server.requests.filter((request) => !isRefresh(request) && request.url.includes('page=3')).length, 1)
  assert.deepEqual(shownIds(), [1, 2, 3, 4])

  stopScrolling.forEach((stop) => stop())
  answerNextPage()
  await settle()

  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
  assert.equal(currentPage().scrollProps.items.nextPage, 4)

  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('a page of the list that shows while a modal arrives stays', async () => {
  const showPage = Promise.withResolvers()
  let answerModal

  server.respond = (request) => request.url.includes('page=2') ? respond(request) : new Promise((resolve) => {
    answerModal = () => resolve(respond(request))
  })

  // The user scrolls on while the modal loads. The modal arrives when Inertia has the next
  // page of the list, but does not show it yet.
  await openModal()
  componentLoads = showPage.promise
  scrollDown()
  await settle()
  answerModal()
  await settle()
  componentLoads = undefined
  showPage.resolve()
  await settle()

  assert.equal(currentPage().props._modal.component, 'Items/Show')
  assert.deepEqual(shownIds(), [1, 2, 3, 4])
  assert.equal(currentPage().scrollProps.items.nextPage, 3)

  server.respond = respond
  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])
})

test('a modal that reloads while the user leaves does not show over the next page', async () => {
  const showPage = Promise.withResolvers()

  await openModal()
  componentLoads = showPage.promise
  await visit(home)
  // Such as by polling. The answer is there before the next page shows.
  router.reload()
  await settle()
  componentLoads = undefined
  showPage.resolve()
  await settle()

  assert.equal(currentPage().component, 'Home')
  assert.equal(currentPage().props._modal, null)
  assert.equal(tab.url, home)
})

test('a list is still refreshed when another modal opens right away', async () => {
  await loadNext()
  await openModal()

  renameItems()

  server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
  await close()

  server.respond = respond
  await openModal(2)

  assert.ok(server.requests.some(({ aborted }) => aborted))
  assert.equal(tab.url, `${origin}/items/2`)
  assert.equal(currentPage().props._modal.component, 'Items/Show')
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4))
})

test('a refresh leaves a list alone that shows other items by now', async () => {
  await loadNext()
  await openModal()

  let filtered = false

  server.respond = (request) => {
    if (isRefresh(request) && !filtered) {
      filtered = true
      router.reload({ data: { status: 'done' }, only: ['items'], reset: ['items'] })
    }

    return respond(request)
  }

  await close()
  await settle()

  assert.equal(tab.url, `${list}?status=done`)
  assert.deepEqual(shownIds(), [2, 4])
})

test('a refresh that is still running leaves a list alone that was reset meanwhile', async () => {
  await loadNext()
  await openModal()

  const answers = []

  server.respond = (request) => isRefresh(request)
    ? new Promise((resolve) => answers.push(() => resolve(respond(request))))
    : respond(request)

  await close()
  renameItems()
  router.reload({ only: ['items'], reset: ['items'] })
  await settle()

  // The newer request is answered first.
  assert.equal(answers.length, 2)
  answers[1]()
  await settle()
  answers[0]()
  await settle()

  assert.deepEqual(shownTitles(), newTitles(1, 2))
  assert.equal(server.requests.filter(isRefresh).length, 2)
})

test('a refresh stops when the user goes to another page', async () => {
  await loadNext()
  await openModal()

  server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
  await close()

  server.requests = []
  server.respond = respond
  await visit(home)
  await visit(list)

  assert.deepEqual(shownIds(), [1, 2])
  assert.equal(server.requests.length, 2)
})

test('the list stays as it is when loading it again fails', async () => {
  await loadNext(2)
  await openModal()

  server.requests = []
  server.respond = (request) => isRefresh(request) ? new Error('offline') : respond(request)

  const stop = router.on('networkError', (event) => event.preventDefault())

  await close()
  stop()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(requestedPages(), [2])
})

test('a refresh that the app refuses carries on after the next visit', async (t) => {
  await loadNext(2)
  await openModal()
  renameItems()

  let refuses = true

  // Like an app that asks for confirmation while a form on the page has changes.
  t.after(router.on('before', ({ detail: { visit } }) => visit.reset.length > 0 && refuses ? false : undefined))

  server.requests = []
  await close()

  assert.deepEqual(requestedPages(), [])
  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])

  refuses = false
  router.reload({ only: ['count'] })
  await settle()

  assert.deepEqual(requestedPages(), [2, 3])
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
})

test('items that move to the next page in between show once with `matchOn()`', async () => {
  matchOn = true
  await loadNext(2)
  await openModal()

  server.respond = (request) => {
    const response = respond(request)

    if (request.url === list) {
      items = [{ id: 11 }, ...items]
    }

    return response
  }

  await close()

  // Item 2 is on the first page and, once item 11 is there, on the second one as well.
  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7])
})

test('a page with only items that moved is not the end of the list', async () => {
  matchOn = true
  await loadNext()
  await openModal()

  // A whole page of new items arrives between the requests.
  server.respond = (request) => {
    if (isRefresh(request) && items.length === 10) {
      items = [{ id: 11 }, { id: 12 }, ...items]
    }

    return respond(request)
  }
  await close()

  assert.deepEqual(shownIds(), [1, 2, 3, 4])

  await loadNext(3)

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})

test('a refresh stops when the server keeps sending the same page', async () => {
  matchOn = true
  await loadNext()
  await openModal()

  server.requests = []
  server.respond = (request) => {
    if (!isRefresh(request)) {
      return respond(request)
    }

    const response = listPage({ ...request, url: list })

    response.scrollProps.items.nextPage = Number(new URL(request.url).searchParams.get('page')) + 1

    return response
  }
  await close()

  assert.deepEqual(requestedPages(), [2, 3, 4])
  assert.deepEqual(shownIds(), [1, 2])
})

test('items that move to an earlier page in between show as they are now', async () => {
  matchOn = true
  await visit(`${list}?page=2`)
  mountList()
  scrollUp()
  await settle()
  await openModal()

  server.respond = (request) => {
    if (isRefresh(request) && items.length === 10) {
      items = items.slice(1)
      renameItems()
    }

    return respond(request)
  }
  await close()

  assert.deepEqual(shownIds().slice(0, 3), [2, 3, 4])
  assert.deepEqual(shownTitles().slice(0, 2), newTitles(2, 3))
})

test('a list keeps all its pages without a request when the page does not load again', async () => {
  await loadNext(2)
  await openModal()
  server.requests.length = 0
  useModal().close({ refresh: false })
  await new Promise((resolve) => setTimeout(resolve, 100))
  await settle()

  assert.equal(tab.url, list)
  assert.equal(server.requests.length, 0)
  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])

  await loadNext()
  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('a list with a single page needs no other requests', async () => {
  await openModal()
  server.requests = []
  await close()

  assert.equal(server.requests.length, 1)
  assert.deepEqual(shownIds(), [1, 2])
})

test('a list that started over does not forget the page it is loading', async () => {
  await loadNext()
  await openModal()
  await close()

  let answerNextPage

  server.requests = []
  server.respond = (request) => request.url.includes('page=3')
    ? new Promise((resolve) => {
      answerNextPage = () => resolve(respond(request))
    })
    : respond(request)

  scrollDown()
  router.reload({ only: ['count'] })
  await settle()
  scrollDown()
  answerNextPage()
  await settle()

  assert.deepEqual(requestedPages(), [3])
  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])
})

test('another page that answers the refresh shows, like for any visit', async () => {
  await loadNext()
  await openModal()

  server.requests = []
  server.respond = (request) => isRefresh(request)
    ? { status: 503, component: 'Error', props: { errors: {}, status: 503 }, url: relative(request.url), version: null }
    : respond(request)

  await close()

  assert.deepEqual(requestedPages(), [2])
  assert.equal(currentPage().component, 'Error')
  assert.equal(currentPage().props.items, undefined)
})

test('going back to the list shows it as it was after the refresh', async () => {
  await loadNext(2)
  await openModal()
  renameItems()
  await close()
  unmountList()
  await visit(home)
  await tab.go(-1)

  assert.equal(tab.url, list)
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))

  mountList()
  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('a change to the list while it refreshes is not undone', async () => {
  await loadNext(2)
  await openModal()
  renameItems()

  let changed = false

  server.respond = (request) => {
    const response = respond(request)

    // The server saves the change after it answered, and the app then shows it.
    if (isRefresh(request) && !changed) {
      changed = true
      items = [{ id: 11, title: 'New 11' }, ...items.filter(({ id }) => id !== 3)]
      router.replaceProp('items.data', (shown) => [{ id: 11, title: 'New 11' }, ...shown.filter(({ id }) => id !== 3)])
    }

    return response
  }

  assert.deepEqual(await watchList(close), [[1, 2, 3, 4, 5, 6], [11, 1, 2, 4, 5, 6]])
  assert.deepEqual(shownTitles(), newTitles(11, 1, 2, 4, 5, 6))
})

test('a list that keeps changing stops refreshing', async () => {
  await loadNext(2)
  await openModal()

  let messages = 0

  server.requests = []
  server.respond = (request) => {
    if (isRefresh(request) && messages < 50) {
      messages++
      router.replaceProp('items.data', (shown) => [...shown, { id: 100 + messages }])
    }

    return respond(request)
  }

  await close()

  assert.ok(messages < 10, `${messages} requests`)
  assert.deepEqual(shownIds().slice(0, 6), [1, 2, 3, 4, 5, 6])
  assert.equal(shownIds().length, 6 + messages)
})

test('a refresh keeps the flash data of the page', async (t) => {
  await loadNext(2)
  await openModal()

  server.respond = (request) => ({ ...respond(request), flash: isRefresh(request) ? undefined : { message: 'Saved' } })

  let flashes = 0

  t.after(router.on('flash', () => flashes++))
  await close()

  assert.deepEqual(requestedPages().slice(-2), [2, 3])
  assert.deepEqual(currentPage().flash, { message: 'Saved' })
  assert.equal(flashes, 1)
})

test('a refresh carries on when another part of the URL changes', async () => {
  await loadNext(2)
  await openModal()
  renameItems()

  let changed = false

  server.respond = (request) => {
    // Like another list on the page, which puts the page that is on the screen in the URL.
    if (isRefresh(request) && !changed) {
      changed = true
      router.replace({ url: '/items?orders=2', preserveScroll: true, preserveState: true })
    }

    return respond(request)
  }

  await close()

  assert.equal(tab.url, `${list}?orders=2`)
  assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
})

test('the list stays when the server puts the parameters in another order', async () => {
  // Like Laravel, which sorts them.
  server.respond = (request) => {
    const response = respond(request)
    const url = new URL(response.url, origin)

    url.searchParams.sort()

    return { ...response, url: relative(url.href) }
  }

  await openModal()
  router.reload({ data: { status: 'open', search: '' }, only: ['items'], reset: ['items'], replace: true })
  await settle()
  await loadNext()

  assert.deepEqual(await watchList(close), [[1, 3, 5, 7]])
  assert.equal(tab.url, `${list}?search=&status=open`)
})

test('a list loads its next page while the URL of the modal has the same page parameter', async () => {
  await visit(`${origin}/items/2?page=2`)
  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4])

  await loadNext()

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6])
  assert.equal(tab.url, `${origin}/items/2?page=2`)

  // The page of the modal is not one of the list.
  router.reload({ only: ['items'], reset: ['items'], data: { status: 'open' } })
  await settle()

  assert.deepEqual(shownIds(), [1, 3])
})

test('a refresh loads the right pages while the URL of the next modal has the same page parameter', async () => {
  for (const page of [1, 2, 3]) {
    items = makeItems(10)
    server.respond = respond
    await visit(home)
    await visit(list)
    mountList()
    await loadNext(2)
    await openModal()

    renameItems()
    server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
    await close()

    server.respond = respond
    await visit(`${origin}/items/2?page=${page}`)

    assert.deepEqual(shownTitles(), newTitles(1, 2, 3, 4, 5, 6))
    assert.equal(tab.url, `${origin}/items/2?page=${page}`)
  }
})

test('a refresh waits until the validation errors are gone', async () => {
  items = makeItems(4)
  await visit(list)
  mountList()
  await loadNext()
  await openModal()

  items = makeItems(8)
  server.respond = (request) => isRefresh(request) ? UNANSWERED : respond(request)
  await close()

  // Inertia fires no `success` event then, which `<InfiniteScroll>` needs to start over.
  let errors = { title: 'Required' }

  server.respond = (request) => {
    const response = respond(request)

    return { ...response, props: { ...response.props, errors } }
  }
  await openModal(2)

  assert.deepEqual(currentPage().props.errors, errors)
  assert.deepEqual(shownIds(), [1, 2, 3, 4])

  errors = {}
  server.requests = []
  router.reload()
  await settle()

  assert.equal(server.requests.filter(isRefresh).length, 1)

  await loadNext(2)

  assert.deepEqual(shownIds(), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('another page of a list with plain values does not count as a page that was added', async () => {
  server.respond = (request) => {
    const response = respond(request)

    if (response.props.items) {
      response.props.items.data = response.props.items.data.map(({ id }) => id)
    }

    return response
  }

  const edges = () => {
    const { previousPage, nextPage } = currentPage().scrollProps.items

    return { items: currentPage().props.items.data, previousPage, nextPage }
  }

  await visit(`${list}?page=2`)
  mountList()

  items = [{ id: 0 }, ...items]
  await visit(`${list}?page=3`)

  assert.deepEqual(edges(), { items: [4, 5], previousPage: 2, nextPage: 4 })

  // A page that is added does.
  mountList()
  await loadNext()

  assert.deepEqual(edges(), { items: [4, 5, 6, 7], previousPage: 2, nextPage: 5 })
})

test('closing with a new state for the page starts the list over', async () => {
  for (const preserveState of [() => false, 'errors']) {
    unmountList()
    await visit(home)
    await visit(list)
    mountList()
    await loadNext(2)
    router.remember('draft', 'comment')
    await openModal()

    server.requests = []
    await close({ preserveState })

    assert.deepEqual(shownIds(), [1, 2])
    assert.equal(currentPage().scrollProps.items.reset, true)
    // Nor does the page get anything else back that it remembered, like for a plain `false`.
    assert.deepEqual(tab.state.page.rememberedState ?? {}, {})
    assert.equal(server.requests.length, 1)
  }
})

test('items without the property of `matchOn()` all stay', async () => {
  matchOn = true
  items = [{ id: 1 }, { separator: 'Monday' }, { id: 2 }, { separator: 'Sunday' }, { id: 3 }, { separator: 'Friday' }]
  unmountList()
  await visit(home)
  await visit(list)
  mountList()
  await loadNext(2)
  await openModal()

  const before = currentPage().props.items.data

  assert.equal(before.length, 6)
  await close()

  assert.deepEqual(currentPage().props.items.data, before)
})
