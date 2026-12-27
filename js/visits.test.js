import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'
import { UNANSWERED, origin, server, settle, tab } from './testing/browser.js'
import { createApp } from './testing/renderer.js'

// Runs the package inside a real Inertia app, where only the browser and the server
// are faked. These look for a browser while they load, so they come after the fake one.
const { createInertiaApp, http, router } = await import('@inertiajs/vue3')
const { h } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

const home = `${origin}/`
const list = `${origin}/items?status=open`
const item = `${origin}/items/1`
const task = `${origin}/tasks/5`
const comment = `${origin}/comments/9`

// Modals only close to this one with `forceBase()`, since they open from a page.
const base = `${origin}/base`

const returnHere = { 'X-Inertia-Modal-Return': 'true' }

const relative = (url) => url.replace(origin, '')

const listPage = (url = list, overrides = {}) => ({
  component: 'Items/Index',
  props: { items: [1], errors: {} },
  url: relative(url),
  version: null,
  ...overrides,
})

/** Answers like `Emargareten\InertiaModal\Modal`. */
const modalPage = ({ url }, overrides = {}) => ({
  header: 'x-inertia-modal',
  component: 'Dialog',
  props: {
    errors: {},
    _modal: { component: 'Dialog', baseUrl: base, props: {} },
  },
  url: relative(url),
  version: null,
  ...overrides,
})

const partialModalPage = ({ url }, overrides = {}) => ({
  header: 'x-inertia-modal',
  component: 'Items/Index',
  props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, props: { item: 'fresh' } } },
  url: relative(url),
  version: null,
  ...overrides,
})

// The list with fresh items, with everything else as it is on the screen.
const partOfList = ({ url }) => listPage(url, { props: { errors: {}, items: [2] } })

const respond = (request) => [home, list].includes(request.url) ? listPage(request.url) : modalPage(request)

let app
let mounts = 0

// Counts how often a page mounts. Modals have a component of their own.
const component = {
  setup() {
    mounts++

    return () => null
  },
}

await createInertiaApp({
  page: listPage(),
  progress: false,
  resolve: () => component,
  setup({ App, props, plugin }) {
    app = createApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal, { resolve: () => ({ render: () => null }) })

    app.mount({})
  },
})

const currentPage = () => app.config.globalProperties.$page

const visit = async (url, options = {}) => {
  router.visit(url, options)
  await settle()
}

const close = async (options) => {
  useModal().leave(options)
  await settle()
}

const reload = async (options) => {
  router.reload(options)
  await settle()
}

/** Wait until the request of a visit that just started is on its way. */
const requestSent = async () => {
  const { length } = server.requests

  while (server.requests.length === length) {
    await null
  }
}

/** Wait for something that takes a while, such as while a modal animates out. */
const until = async (condition) => {
  for (let tries = 0; !condition(); tries++) {
    assert.ok(tries < 200, `Timed out at ${tab.url}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const countMounts = async (callback) => {
  mounts = 0
  await callback()

  return mounts
}

const record = async (event, callback) => {
  const details = []
  const stop = router.on(event, ({ detail }) => {
    details.push(detail)
  })

  await callback()
  stop()

  return details
}

beforeEach(async () => {
  server.respond = respond
  router.flushAll()
  await settle()
  await visit(home)
  await visit(list)

  tab.keepEntries(2)
  server.requests = []
})

// Prefetched pages would keep the process running until they expire.
after(() => router.flushAll())

test('a modal opened from another modal closes to the page beneath both', async () => {
  await visit(item)
  await visit(task)

  assert.equal(tab.url, task)
  assert.equal(currentPage().props._modal.closeURLs[0], list)

  await close()

  assert.equal(tab.url, list)
  assert.equal(tab.position, 1)
  assert.ok(!currentPage().props._modal)
})

test('modals opened with the return header close one at a time', async () => {
  await visit(item)
  await visit(task, { headers: returnHere })
  await visit(comment, { headers: returnHere })

  await close()
  assert.equal(tab.url, task)
  assert.equal(currentPage().props._modal.closeURLs[0], item)

  await close()
  assert.equal(tab.url, item)
  assert.equal(tab.position, 2)
  assert.equal(currentPage().component, 'Items/Index')
  assert.equal(currentPage().props._modal.closeURLs[0], list)

  await close()
  assert.equal(tab.url, list)
  assert.equal(tab.position, 1)
  assert.ok(!currentPage().props._modal)
})

test('what a modal sends tells the server where the modal closes to', async () => {
  const headers = { 'X-App': 'yes' }
  const sent = async (method) => {
    await visit(tab.url, { method, headers })

    return server.requests.at(-1).headers['x-inertia-modal-redirect']
  }

  assert.equal(await sent('delete'), undefined)

  await visit(item)
  assert.equal(await sent('delete'), list)
  assert.equal(await sent('put'), list)
  assert.equal(await sent('get'), undefined)

  await visit(task, { headers: returnHere })
  assert.equal(await sent('post'), item)

  // The page behind it was filtered since.
  await close()
  await visit(list)
  await visit(item)
  server.respond = partOfList
  await reload({ data: { status: 'closed' }, only: ['items'] })
  server.respond = respond
  assert.equal(await sent('delete'), `${origin}/items?status=closed`)

  // The app may use the same headers for other visits.
  assert.deepEqual(headers, { 'X-App': 'yes' })
})

test('what a modal sends has a base URL that a header can hold, at the address of the browser', async () => {
  server.respond = (request) => modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: 'http://internal.test/פריטים?status=open#top', forceBase: true, props: {} } },
  })
  await visit(item)
  await visit(item, { method: 'delete' })

  assert.equal(
    server.requests.at(-1).headers['x-inertia-modal-redirect'],
    `${origin}/${encodeURIComponent('פריטים')}?status=open`,
  )
})

test('the close URLs survive browser back and forward', async () => {
  await visit(item)
  await visit(task, { headers: returnHere })

  await tab.go(-1)
  assert.equal(tab.url, item)
  assert.equal(currentPage().props._modal.closeURLs[0], list)

  await tab.go(1)
  assert.equal(tab.url, task)

  await close()
  assert.equal(tab.url, item)

  await close()
  assert.equal(tab.url, list)
})

test('a modal that loads in full stays over the page only when the assets have changed', async () => {
  const behind = async (location, options, version, headers) => {
    window.sessionStorage.removeItem('inertia-modal-next')
    tab.loaded.length = 0
    server.respond = () => ({
      status: 409,
      headers: { 'x-inertia-location': location, ...(version && { 'x-inertia-version': version }), ...headers },
    })
    await visit(options.url ?? task, options)

    assert.deepEqual(tab.loaded, [location])

    return JSON.parse(window.sessionStorage.getItem('inertia-modal-next'))?.backdropURL
  }

  assert.equal(await behind(task, {}, 'new'), relative(list))
  // The server redirected to the modal first.
  assert.equal(await behind(task, { url: `${origin}/items`, method: 'post' }, 'new'), relative(list))
  // Before inertia-laravel 3.2.
  assert.equal(await behind(task, {}), relative(list))
  assert.equal(await behind(`${task}?tags%5B0%5D=1`, { url: `${task}?tags[]=1` }), relative(list))

  // With `Inertia::location()`, such as after logging in.
  assert.equal(await behind(task, { url: `${origin}/login`, method: 'post' }), undefined)
  assert.equal(await behind(task, { url: task, method: 'post' }), undefined)
  assert.equal(await behind(task, { url: `${origin}/latest` }), undefined)

  // With `withBasePage()`.
  const direct = { 'x-inertia-modal-direct': 'true' }

  assert.equal(await behind(task, { url: `${origin}/login`, method: 'post' }, 'new', direct), undefined)
  assert.equal(await behind(task, {}, undefined, direct), undefined)
})

test('going back after closing a modal skips the modal', async () => {
  await visit(item)
  await close()

  assert.equal(tab.url, list)
  assert.equal(server.requests.at(-1).url, list)

  await tab.go(-1)
  assert.equal(tab.url, home)
  assert.ok(!currentPage().props._modal)
})

test('closing with the replace option does not duplicate the page beneath', async () => {
  await visit(item)
  await close({ replace: true })

  assert.equal(tab.position, 1)
  assert.equal(tab.url, list)
})

test('closing can keep the modal in the history', async () => {
  await visit(item)
  await close({ replace: false })

  assert.deepEqual(tab.urls, [home, list, item, list])

  await tab.go(-1)
  await settle()
  assert.equal(useModal().show.value, true)
})

test('a modal that was not opened from its close URL is replaced', async () => {
  const other = `${origin}/other`

  server.respond = (request) => {
    const page = modalPage(request)
    Object.assign(page.props._modal, { baseUrl: other, forceBase: true })

    return page
  }
  await visit(item)

  server.respond = (request) => listPage(request.url)
  await close()

  assert.deepEqual(tab.urls, [home, list, other])
})

test('closing keeps the modal in the history when the browser cannot read it', async () => {
  await tab.withoutNavigationAPI(async () => {
    await visit(item)
    await close()
  })

  assert.deepEqual(tab.urls, [home, list, item, list])
})

test('closing replaces the modal when the browser refuses to go back', async () => {
  await tab.refusingToGoBack(async () => {
    await visit(item)
    await close()
  })

  assert.deepEqual(tab.urls, [home, list, list])
})

test('closing twice only leaves the modal once', async () => {
  await visit(item)

  useModal().leave()
  await close()

  assert.equal(tab.position, 1)
  assert.equal(tab.url, list)
})

test('a visit started right after closing wins', async () => {
  const other = `${origin}/other`

  server.respond = (request) => request.url === other ? listPage(other) : respond(request)
  await visit(item)

  useModal().leave()
  await visit(other)

  assert.equal(tab.url, other)
  assert.equal(currentPage().url, '/other')
})

test('the modal stays open when closing is cancelled', async () => {
  const { show, vnode } = useModal()

  const staysOpen = async (options) => {
    const mounted = vnode.value

    useModal().close()
    await close(options)

    assert.equal(tab.url, item)
    assert.equal(show.value, true)
    assert.equal(vnode.value.key, mounted.key)
  }

  await visit(item)
  await staysOpen({ onBefore: () => false })

  const stop = router.on('before', (event) => event.preventDefault())
  await staysOpen()
  stop()
})

test('the modal opens again when closing fails', async () => {
  await visit(item)

  server.respond = () => new Error('offline')
  await close({ onNetworkError: () => false })

  assert.equal(tab.url, item)
  assert.equal(currentPage().url, '/items/1')
  assert.equal(useModal().show.value, true)
  assert.equal(useModal().vnode.value.key, currentPage().props._modal.key)

  server.respond = respond
  await close()
  assert.equal(tab.position, 1)
  assert.equal(tab.url, list)
  assert.equal(useModal().show.value, false)
})

test('the modal opens again when another visit interrupts closing it', async () => {
  const { show, vnode } = useModal()
  const isOpen = () => show.value && Boolean(vnode.value)

  await visit(item)
  server.respond = (request) => request.url === list ? listPage() : partialModalPage(request)

  // The visit stays on the modal.
  useModal().leave()
  await requestSent()
  await visit(item, { only: ['_modal.props.item'], preserveState: true })
  assert.equal(tab.url, item)
  assert.equal(currentPage().props._modal.props.item, 'fresh')
  assert.equal(isOpen(), true)

  // The visit fails.
  server.respond = () => new Error('offline')
  useModal().leave()
  await requestSent()
  await visit(task, { onNetworkError: () => false })
  assert.equal(tab.url, item)
  assert.equal(isOpen(), true)

  // The visit leads to another page.
  server.respond = respond
  useModal().leave()
  await requestSent()
  await visit(home)
  assert.equal(tab.url, home)
  assert.equal(show.value, false)
})

test('a response that changes the modal while it closes does not open it again', async () => {
  await visit(item)

  server.respond = (request) => request.url === list ? UNANSWERED : partialModalPage(request)
  useModal().close()
  router.reload({ only: ['_modal.props.item'] })
  await until(() => currentPage().props._modal.props.item === 'fresh')

  assert.equal(useModal().show.value, false)
})

describe('close()', () => {
  let animations

  /** Close the modal with an animation that runs until it is taken off the list. */
  const startClosing = async () => {
    useModal().close()
    animations.push({ playState: 'running', effect: { getComputedTiming: () => ({ endTime: 200 }) } })
    await requestSent()
    await animationFrames()
  }

  const animationFrames = () => new Promise((resolve) => setTimeout(resolve, 30))

  const finishAnimation = async () => {
    animations.length = 0
    await animationFrames()
    await settle()
  }

  beforeEach(async () => {
    animations = []
    document.getAnimations = () => [...animations]
    await visit(item)
    server.requests.length = 0
  })

  after(() => {
    delete document.getAnimations
  })

  test('loads the page behind while the modal animates out, and shows it after that', async () => {
    const { show, vnode, props } = useModal()

    await startClosing()
    assert.equal(show.value, false)
    assert.ok(vnode.value)
    assert.ok(props.value)
    assert.equal(tab.url, item)
    assert.equal(server.requests.length, 1)

    await finishAnimation()
    assert.ok(!vnode.value)
    assert.equal(tab.url, list)
    assert.equal(server.requests.length, 1)
    assert.equal(server.requests[0].headers['x-inertia-modal-close'], 'true')
    assert.equal(server.requests[0].headers['x-inertia-modal-hold'], undefined)
  })

  test('leave() does not wait for the animation, or visit again', async () => {
    await startClosing()
    useModal().leave()
    assert.ok(!useModal().vnode.value)

    useModal().leave()
    await until(() => tab.url === list)
    assert.equal(server.requests.length, 1)
    await finishAnimation()
  })

  test('leave() with options takes over', async () => {
    const finished = []

    await startClosing()
    useModal().leave({ onFinish: (visit) => finished.push(visit.completed) })
    await finishAnimation()

    assert.equal(tab.url, list)
    assert.deepEqual(finished, [true])
    assert.deepEqual(server.requests.map(({ aborted }) => Boolean(aborted)), [true, false])
  })

  test('leave() that is cancelled keeps the modal open', async () => {
    await startClosing()
    useModal().leave({ onBefore: () => false })
    await finishAnimation()

    assert.equal(tab.url, item)
    assert.equal(useModal().show.value, true)
  })

  test('opens the modal again when the page fails to load', async () => {
    const stop = router.on('networkError', (event) => event.preventDefault())

    server.respond = () => new Error('offline')
    await startClosing()
    assert.equal(useModal().show.value, false)

    await finishAnimation()
    stop()
    assert.equal(tab.url, item)
    assert.equal(useModal().show.value, true)
  })

  test('a request that was sent right before goes through', async () => {
    const finished = []

    server.respond = (request) => request.method === 'GET' ? respond(request) : partialModalPage({ url: item })
    router.delete(task, { only: ['_modal.props'], onFinish: (visit) => finished.push(visit.completed) })
    useModal().close()
    await until(() => tab.url === list)

    assert.deepEqual(finished, [true])
    assert.deepEqual(server.requests.map(({ method, url }) => `${method} ${url}`), [`DELETE ${task}`, `GET ${list}`])
  })

  test('a request that already leads elsewhere is not followed by another visit', async () => {
    server.respond = () => listPage(home)
    router.delete(task)
    useModal().close()
    await until(() => tab.url === home && !useModal().vnode.value)

    assert.equal(server.requests.length, 1)
  })

  test('a link that is still loading is not followed', async () => {
    server.respond = (request) => request.url === task ? UNANSWERED : respond(request)
    router.visit(task)
    await requestSent()
    useModal().close()
    await until(() => tab.url === list)

    assert.deepEqual(server.requests.map(({ url, aborted }) => [url, Boolean(aborted)]), [[task, true], [list, false]])
  })

  test('another visit during the animation goes on', async () => {
    await startClosing()
    router.visit(task)
    await until(() => tab.url === task && useModal().show.value)

    await finishAnimation()
    assert.equal(tab.url, task)
    assert.equal(useModal().show.value, true)
  })

  test('refresh: false shows the page as it is, without a request', async () => {
    server.respond = (request) => partialModalPage(request, {
      props: { errors: { name: 'Required' }, _modal: { component: 'Dialog', baseUrl: base, props: {} } },
    })
    await visit(item, { method: 'put', preserveState: true })
    router.replaceProp('items', [1, 2])
    await settle()
    server.requests.length = 0

    const opened = tab.position
    const mounted = await countMounts(async () => {
      useModal().close({ refresh: false })
      assert.equal(useModal().show.value, false)
      assert.equal(tab.url, item)
      await until(() => tab.url === list)
      await settle()
    })

    assert.equal(server.requests.length, 0)
    assert.equal(mounted, 0)
    assert.equal(tab.position, opened - 1)
    assert.deepEqual(currentPage().props, { items: [1, 2], errors: {}, _modal: null })
  })

  test('refresh: false also loads nothing with visit options for what to load', async () => {
    for (const names of [{ only: ['items'] }, { except: ['stats'] }, { reset: ['items'] }]) {
      server.respond = (request) => request.url === list ? listPage(list, { props: { items: [1], stats: 5, errors: {} }, mergeProps: ['items'] }) : modalPage(request)
      await visit(list)
      await visit(item)
      server.requests.length = 0

      useModal().close({ refresh: false, visitOptions: names })
      await until(() => tab.url === list)
      await settle()

      assert.equal(server.requests.length, 0)
      assert.deepEqual(currentPage().props, { items: [1], stats: 5, errors: {}, _modal: null })
    }
  })

  test('refresh: false loads what it can not show yet', async () => {
    const closes = async (url) => {
      server.requests.length = 0
      useModal().close({ refresh: false })
      await until(() => tab.url === url)
      await settle()

      return server.requests.map((request) => relative(request.url))
    }

    // Only the URL of the modal beneath is known.
    await visit(task, { headers: returnHere })
    assert.deepEqual(await closes(item), ['/items/1'])

    server.respond = (request) => request.url === list ? listPage(list, { deferredProps: { default: ['stats'] } }) : modalPage(request)
    await visit(home)
    router.visit(list)
    await until(() => tab.url === list)
    server.respond = (request) => request.url === list ? UNANSWERED : modalPage(request)
    await visit(item)
    assert.deepEqual(await closes(list), ['/items?status=open'])
    assert.equal(server.requests[0].headers['x-inertia-partial-data'], 'stats')
  })

  test('refresh: false does not miss what the modal loads again', async () => {
    const reloads = {
      'a reload of the page': () => {
        router.reload({ only: ['items'] })
        useModal().close({ refresh: false })
      },
      'a form that asks for it': () => {
        router.put(item, {}, { only: ['_modal', 'items'], onSuccess: () => useModal().close({ refresh: false }) })
      },
    }

    for (const [name, reload] of Object.entries(reloads)) {
      await visit(item)
      server.respond = (request) => {
        if (request.url !== list) {
          return partialModalPage(request)
        }

        // Closing cancels the slow request for only the items.
        return request.headers['x-inertia-partial-data'] ? UNANSWERED : listPage(list, { props: { errors: {}, items: [name] } })
      }
      reload()
      await until(() => tab.url === list)
      await settle()

      assert.deepEqual(currentPage().props.items, [name])
      server.respond = respond
    }
  })

  test('passes the visit options on', async () => {
    const called = []

    useModal().close({
      visitOptions: {
        replace: false,
        headers: { 'X-Test': 'yes' },
        onCancelToken: () => called.push('token'),
        onSuccess: () => called.push('success'),
      },
    })
    await until(() => called.includes('success'))

    assert.deepEqual(called, ['token', 'success'])
    assert.equal(server.requests[0].headers['x-test'], 'yes')

    await tab.go(-1)
    await settle()
    assert.equal(tab.url, item)
    assert.equal(useModal().show.value, true)
  })

  test('ignores what a callback passes', async () => {
    for (const value of [currentPage(), false, null, 'close']) {
      await visit(item)
      server.requests.length = 0
      useModal().close(value)
      await until(() => tab.url === list)
      await settle()
      assert.equal(server.requests.length, 1)
    }
  })

  describe('from the server', () => {
    const closing = { header: 'x-inertia-modal-close' }

    beforeEach(() => {
      server.respond = (request) => request.method === 'DELETE' ? closing : respond(request)
    })

    test('lets the form finish, and closes the modal', async () => {
      const opened = tab.position
      const called = []

      await visit(item, { method: 'put', preserveState: true })
      server.requests.length = 0

      const mounted = await countMounts(async () => {
        router.delete(item, {
          onSuccess: () => called.push(`success at ${relative(tab.url)}`),
          onFinish: () => called.push('finish'),
        })
        await until(() => tab.url === list)
        await settle()
      })

      assert.deepEqual(called, ['success at /items/1', 'finish'])
      assert.deepEqual(server.requests.map(({ method, url }) => `${method} ${relative(url)}`), ['DELETE /items/1', 'GET /items?status=open'])
      assert.equal(mounted, 0)
      assert.equal(tab.position, opened - 1)
      assert.ok(!useModal().vnode.value)
    })

    test('keeps the page as it is until the modal has closed', async () => {
      server.respond = (request) => {
        if (request.method === 'DELETE') {
          return closing
        }

        return request.url === list ? UNANSWERED : respond(request)
      }

      // What is left of earlier responses should not count again.
      const page = currentPage()
      const { items } = page.props
      const called = []
      const stop = router.on('flash', () => called.push('flash'))

      Object.assign(page, { mergeProps: ['items'], deferredProps: { default: ['stats'] }, flash: { message: 'Saved' } })
      page.props.errors = { name: 'Required' }

      router.delete(item, { only: ['items'], onSuccess: () => called.push('success'), onError: () => called.push('error') })
      await until(() => server.requests.length > 1)
      await settle()
      stop()

      assert.deepEqual(called, ['success'])
      assert.equal(server.requests.length, 2)
      assert.equal(useModal().show.value, false)
      assert.equal(tab.url, item)
      assert.deepEqual(currentPage().props.items, items)
    })

    test('works together with a callback that closes the modal', async () => {
      for (const callback of [() => useModal().close(), () => useModal().leave()]) {
        await visit(item)
        server.requests.length = 0
        router.delete(item, { onSuccess: callback })
        await until(() => tab.url === list)
        await settle()

        assert.deepEqual(server.requests.map(({ method }) => method), ['DELETE', 'GET'])
      }
    })

    test('returns to the modal beneath', async () => {
      await visit(task, { headers: returnHere })
      router.delete(task)
      await until(() => tab.url === item)
      await settle()

      assert.equal(useModal().show.value, true)
    })
  })

  test('going back during the animation goes on', async () => {
    await startClosing()
    tab.go(-1)
    await until(() => tab.url === list)

    await finishAnimation()
    assert.equal(tab.url, list)
    assert.ok(!useModal().vnode.value)
  })
})

test('a modal of which only a part was loaded is shown', async () => {
  server.respond = (request) => partialModalPage(request)
  await visit(item, { only: ['_modal.props.item'] })

  assert.ok(currentPage().props._modal.key)
  assert.equal(useModal().show.value, true)
})

test('a modal prop named key does not replace the key of the modal', async () => {
  server.respond = (request) => {
    const page = modalPage(request)
    page.props._modal.props.key = 'general'

    return page
  }
  await visit(item)

  assert.equal(useModal().vnode.value.key, currentPage().props._modal.key)
})

test('a closed modal can be opened again', async () => {
  await visit(item)
  useModal().close()
  await settle()
  assert.equal(useModal().show.value, false)

  await visit(item)
  assert.equal(useModal().show.value, true)

  await tab.go(-1)
  assert.equal(useModal().show.value, false)

  await tab.go(1)
  assert.equal(useModal().show.value, true)
})

test('closing with a partial visit removes the modal from the page', async () => {
  await visit(item)
  await close({ except: ['filters'] })
  assert.ok(!currentPage().props._modal)

  // Also when the visit names a part of the modal, which Inertia merges in its own way.
  await visit(item)
  await close({ except: ['_modal.props.history'] })
  assert.equal(tab.url, list)
  assert.ok(!currentPage().props._modal)
  assert.equal(useModal().show.value, false)

  await visit(home)
  await tab.go(-1)
  assert.equal(tab.url, list)
  assert.equal(useModal().show.value, false)
})

describe('props of the page behind a modal', () => {
  const answers = { items: [1, 2], count: 2, lazy: 'fresh', optional: 'loaded' }

  // The names that a request asks for, or nothing when it asks for everything.
  const only = ({ headers }) => headers['x-inertia-partial-data']?.split(',')

  /** Answers like the server: each URL only has its own props, and the shared ones. */
  const respondWith = (overrides = {}) => (request) => {
    const isPage = request.url.startsWith(`${origin}/items?`)
    const names = only(request)

    if (!names) {
      return isPage
        ? listPage(request.url, { props: { errors: {}, items: [1], count: 1, flash: null } })
        : modalPage(request, { props: { ...modalPage(request).props, flash: null } })
    }

    const pick = (props) => Object.fromEntries(Object.entries(props).filter(([name]) => names.includes(name)))
    const shared = { errors: {}, ...pick({ flash: 'Saved' }) }

    return isPage
      ? listPage(request.url, { props: { ...shared, ...pick(answers) }, ...overrides })
      : partialModalPage(request, {
        props: {
          ...shared,
          _modal: names.includes('_modal') ? modalPage(request).props._modal : { component: 'Dialog', props: { lazy: 'fresh' } },
        },
        ...overrides,
      })
  }

  /** What was requested since the modal opened, such as `/items/1 _modal.props.lazy`. */
  const requested = () => server.requests.map((request) => `${relative(request.url)} ${only(request) ?? 'everything'}`)

  beforeEach(async () => {
    server.respond = respondWith()
    await visit(list)
    await visit(item)
    server.requests = []
  })

  test('load from the URL of that page', async () => {
    const { key } = currentPage().props._modal

    assert.equal(await countMounts(() => reload({ only: ['items'] })), 0)

    assert.deepEqual(requested(), ['/items?status=open items'])
    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(currentPage().props.count, 1)
    assert.equal(currentPage().props._modal.key, key)
    assert.equal(useModal().show.value, true)
    assert.equal(tab.url, item)
    assert.equal(tab.position, 2)

    // Coming back to the history entry shows them as well.
    await visit(home)
    await tab.go(-1)
    assert.deepEqual(currentPage().props.items, [1, 2])
  })

  test('may be named `modal`', async () => {
    let version = 0

    server.respond = (request) => {
      if (request.url === item) {
        return modalPage(request, only(request) && { ...partialModalPage(request), props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, props: { modal: 'loaded' } } } })
      }

      return listPage(request.url, { props: { errors: {}, modal: { component: `Phone ${++version}` } } })
    }
    await visit(list)
    await visit(item)
    server.requests = []

    assert.deepEqual(currentPage().props.modal, { component: 'Phone 1' })

    await reload({ only: ['modal'] })
    await reload({ only: ['modal.component'] })
    await reload({ only: ['_modal.props.modal'] })

    assert.deepEqual(requested(), ['/items?status=open modal', '/items?status=open modal.component', '/items/1 _modal.props.modal'])
    assert.deepEqual(currentPage().props.modal, { component: 'Phone 3' })
    assert.deepEqual(currentPage().props._modal.props, { modal: 'loaded' })
    assert.equal(useModal().show.value, true)

    useModal().leave()
    await settle()

    assert.deepEqual(currentPage().props.modal, { component: 'Phone 4' })
    assert.equal(currentPage().props._modal ?? null, null)
    assert.equal(tab.url, list)
  })

  test('load from the URL of that page when they start over', async () => {
    await reload({ reset: ['items'] })

    assert.deepEqual(requested(), ['/items?status=open items'])
    assert.equal(server.requests[0].headers['x-inertia-reset'], 'items')
  })

  test('load from the URL of that page with exceptions', async () => {
    const excepted = async (except) => {
      server.requests = []
      await reload({ except })

      return server.requests.map(({ url, headers }) => `${relative(url)} ${headers['x-inertia-partial-except']}`)
    }

    assert.deepEqual(await excepted(['_modal']), ['/items?status=open _modal'])
    assert.deepEqual(await excepted(['count']), ['/items?status=open count'])
    assert.deepEqual(await excepted(['_modal.props.lazy']), ['/items/1 _modal.props.lazy'])
    assert.deepEqual((await excepted(['_modal.props.lazy', 'count'])).toSorted(), ['/items/1 _modal.props.lazy', '/items?status=open count'])
    assert.equal(currentPage().props._modal.component, 'Dialog')
  })

  test('load from the URL of that page with a visit that is not a reload', async () => {
    assert.equal(await countMounts(() => visit(item, { only: ['items'], data: { status: 'closed' } })), 0)

    assert.deepEqual(requested(), ['/items?status=closed items'])
    assert.equal(tab.url, item)
    assert.equal(useModal().show.value, true)
  })

  test('are left alone by a reload without names', async () => {
    await reload()

    assert.deepEqual(requested(), ['/items/1 everything'])
  })

  test('load next to those of the modal', async () => {
    const finished = []

    await reload({
      only: ['_modal.props.lazy', 'items'],
      data: { status: 'closed' },
      onSuccess: () => finished.push(server.requests.length),
      onFinish: () => finished.push('finish'),
    })

    assert.deepEqual(requested().toSorted(), ['/items/1?status=closed _modal.props.lazy', '/items?status=closed items'])
    assert.deepEqual(finished, [2, 'finish'])
    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(currentPage().props._modal.props.lazy, 'fresh')
    assert.equal(tab.url, `${item}?status=closed`)
  })

  test('do not cancel the requests of the modal', async () => {
    let answer

    server.respond = (request) => new Promise((resolve) => {
      answer = () => resolve(respondWith()(request))
    })
    await reload({ only: ['_modal.props.lazy'] })
    const answerModal = answer

    server.respond = respondWith()
    await reload({ only: ['items'] })
    await reload({ only: ['count'] })
    answerModal()
    await settle()

    assert.equal(currentPage().props.count, 2)
    assert.equal(currentPage().props._modal.props.lazy, 'fresh')
  })

  test('do not cancel the requests of the modal with a visit that is not a reload', async () => {
    let answerModal

    server.respond = (request) => new Promise((resolve) => {
      answerModal = () => resolve(respondWith()(request))
    })
    await reload({ only: ['_modal.props.lazy'] })

    server.respond = respondWith()
    await visit(item, { only: ['items'], data: { status: 'closed' } })
    answerModal()
    await settle()

    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(currentPage().props._modal.props.lazy, 'fresh')
  })

  test('keep the modal when an optimistic update of it fails', async () => {
    let fail

    server.respond = () => new Promise((resolve) => {
      fail = () => resolve(new Error('The network is down.'))
    })
    router.optimistic(({ _modal: modal }) => ({ _modal: { ...modal, props: { done: true } } })).put(item, {}, {
      only: ['_modal.props'],
      onNetworkError: () => false,
    })
    await settle()
    assert.equal(currentPage().props._modal.props.done, true)

    server.respond = respondWith()
    await reload({ only: ['items'] })
    fail()
    await settle()

    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(currentPage().props._modal.component, 'Dialog')
    assert.equal(useModal().show.value, true)
  })

  test('of an earlier filter do not arrive after those of a later one', async () => {
    const answersOf = {}

    // The request of the modal is answered, so the app can no longer cancel the visit.
    server.respond = (request) => request.url.startsWith(`${item}?`)
      ? respondWith()(request)
      : new Promise((resolve) => {
        const status = new URL(request.url).searchParams.get('status')

        answersOf[status] = () => resolve(listPage(request.url, { props: { errors: {}, items: [status] } }))
      })

    await reload({ only: ['_modal.props.lazy', 'items'], data: { status: 'closed' } })
    await reload({ only: ['count'] })
    await reload({ only: ['items', 'count'], data: { status: 'late' } })
    answersOf.late()
    await settle()
    answersOf.closed()
    await settle()

    assert.deepEqual(currentPage().props.items, ['late'])
    // Other visits are still up to the app.
    assert.deepEqual(server.requests.filter(({ aborted }) => aborted).map(({ url }) => relative(url)), ['/items?status=closed'])
  })

  test('do not load next to those of the modal when the app refuses the visit', async () => {
    const stop = router.on('before', () => false)

    await reload({ only: ['_modal.props.lazy', 'items'] })
    stop()

    assert.deepEqual(requested(), [])
  })

  test('are cancelled together with those of the modal', async () => {
    let token

    server.respond = () => UNANSWERED
    await reload({
      only: ['_modal.props.lazy', 'items'],
      onCancelToken: (cancelToken) => {
        token = cancelToken
      },
    })
    token.cancel()
    await settle()

    assert.deepEqual(server.requests.map(({ aborted }) => aborted), [true, true])
  })

  test('load after a form that names them', async () => {
    const seen = []

    await visit(item, {
      method: 'put',
      only: ['_modal.props', 'items', 'flash', 'optional'],
      preserveState: true,
      onSuccess: (page) => seen.push(page.props.items, page.props._modal.props.lazy),
    })

    assert.deepEqual(requested(), ['/items/1 _modal.props,items,flash,optional', '/items?status=open items,optional'])
    // The callback of the form runs before they arrive.
    assert.deepEqual(seen, [[1], 'fresh'])
    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(currentPage().props.flash, 'Saved')
    // The page did not have this one before.
    assert.equal(currentPage().props.optional, 'loaded')
    assert.equal(tab.url, item)
  })

  test('start over after a form that resets them', async () => {
    await visit(item, { method: 'put', only: ['_modal.props', 'count'], reset: ['items', 'flash'], preserveState: true })

    assert.deepEqual(requested().slice(1), ['/items?status=open count,items'])
    assert.equal(server.requests[1].headers['x-inertia-reset'], 'items')
  })

  test('load after a form that asks for everything but the modal', async () => {
    const names = () => server.requests.map(({ url, headers }) => `${relative(url)} ${headers['x-inertia-partial-except']}`)
    const { _modal: modal } = currentPage().props

    server.respond = (request) => request.url === item
      ? partialModalPage(request, { props: { errors: {} } })
      : partOfList(request)
    await visit(item, { method: 'put', except: ['_modal', 'count'], preserveState: true })

    assert.deepEqual(names(), ['/items/1 _modal,count', '/items?status=open _modal,count'])
    assert.deepEqual(currentPage().props.items, [2])
    assert.equal(currentPage().props._modal.key, modal.key)

    // This only asks for the modal.
    server.requests = []
    server.respond = respondWith()
    await visit(item, { method: 'put', except: ['count'], preserveState: true })
    assert.deepEqual(names(), ['/items/1 count'])
  })

  test('do not load after a form with validation errors', async () => {
    server.respond = (request) => partialModalPage(request, {
      props: { errors: { name: 'Required' }, _modal: { component: 'Dialog', baseUrl: base, props: {} } },
    })
    await visit(item, { method: 'put', only: ['_modal.props', 'items'], preserveState: true })

    assert.equal(server.requests.length, 1)

    server.respond = respondWith()
    await reload({ only: ['_modal.props.lazy'] })

    assert.equal(server.requests.length, 2)
  })

  test('do not load after a form that leads to the page', async () => {
    server.respond = () => listPage(list, { props: { errors: {}, items: [3] } })
    await visit(item, { method: 'put', only: ['_modal.props', 'items'], preserveState: true })

    assert.equal(server.requests.length, 1)
    assert.deepEqual(currentPage().props.items, [3])
    assert.equal(useModal().show.value, false)
  })

  test('load after opening a modal that names them', async () => {
    await close()
    server.requests = []

    assert.equal(await countMounts(() => visit(item, { only: ['_modal', 'items'] })), 0)

    assert.deepEqual(requested(), ['/items/1 _modal,items', '/items?status=open items'])
    assert.deepEqual(currentPage().props.items, [1, 2])
    assert.equal(useModal().show.value, true)
  })

  for (const [name, isAnswered] of [['', true], [' and is cancelled', false]]) {
    test(`load again when another modal opens before the request arrives${name}`, async () => {
      let answer

      server.respond = (request) => request.url === list
        ? new Promise((resolve) => {
          answer = () => resolve(respondWith()(request))
        })
        : respondWith()(request)
      await visit(item, { method: 'put', only: ['_modal.props', 'items'], preserveState: true })

      server.respond = respondWith()
      isAnswered ? null : router.cancelAll()
      await visit(task)
      answer()
      await settle()

      assert.equal(tab.url, task)
      assert.deepEqual(currentPage().props.items, [1, 2])
      assert.deepEqual(requested().filter((request) => request.startsWith('/items?')), Array(2).fill('/items?status=open items'))
    })
  }

  test('lead to another page when the server redirects to a URL with a fragment', async () => {
    server.respond = (request) => request.url === list
      ? { status: 409, headers: { 'x-inertia-redirect': '/items/archive#top' } }
      : listPage(request.url)
    await reload({ only: ['items'] })

    assert.deepEqual(requested(), ['/items?status=open items', '/items/archive items'])
    assert.equal(tab.url, `${origin}/items/archive#top`)
    assert.ok(!currentPage().props._modal)
  })

  test('are requested once when the page redirects back to the modal', async () => {
    server.respond = (request) => request.url === list
      ? { status: 409, headers: { 'x-inertia-redirect': '/items/1#top' } }
      : respondWith()(request)
    await reload({ only: ['items'] })

    assert.deepEqual(requested(), ['/items?status=open items', '/items/1 items'])
    assert.equal(useModal().show.value, true)
  })

  test('load the modal again when the assets have changed', async () => {
    const locations = []
    let response
    const stop = http.onError((error) => {
      response = error.response
    })
    const reloadWith = async (location) => {
      server.respond = () => ({ status: 409, headers: { 'x-inertia-location': location } })
      await reload({ only: ['items'] })
      // This is where Inertia goes.
      locations.push(response.headers['x-inertia-location'])
    }

    await reloadWith(list)
    await reloadWith('https://example.com/login')
    stop()

    assert.deepEqual(locations, [item, 'https://example.com/login'])
  })

  test('lead to another page when the server redirects there', async () => {
    server.respond = () => ({ component: 'Login', props: { errors: {} }, url: '/login', version: null })
    await reload({ only: ['items'] })

    assert.equal(currentPage().component, 'Login')
    assert.ok(!currentPage().props._modal)
    assert.equal(tab.url, `${origin}/login`)
  })
})

describe('deferred props of the page that did not arrive when a modal opens', () => {
  const values = { stats: 1, chart: 2, feed: 3, '_modal.props.lazy': 'lazy' }
  const deferredProps = { first: ['stats'], second: ['chart'], third: ['feed'] }

  // Whether the page has a modal over it, whose requests for the page are answered.
  let isOpen

  const requestedNames = (requests, url) => requests
    .filter((request) => request.url === url && request.headers['x-inertia-partial-data'])
    .map((request) => request.headers['x-inertia-partial-data'])

  const respondWith = (answered, modal = {}) => (request) => {
    const only = request.headers['x-inertia-partial-data']?.split(',')

    if (!only) {
      return request.url === list ? listPage(list, { deferredProps }) : modalPage(request, modal)
    }

    if (request.url === item) {
      return partialModalPage(request, { props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, props: { lazy: 'lazy' } } } })
    }

    return isOpen || only.every((prop) => answered.includes(prop))
      ? listPage(list, { props: { errors: {}, ...Object.fromEntries(only.map((prop) => [prop, values[prop]])) } })
      : UNANSWERED
  }

  /**
   * Visit the page, wait until the answered props arrive, and open the modal. Returns the
   * names of the props that were requested since.
   */
  const openModal = async (answered, modal, options) => {
    isOpen = false
    server.respond = respondWith(answered, modal)
    await visit(home)
    server.requests = []
    await visit(list)
    isOpen = true

    const { length } = server.requests
    await visit(item, options)

    return requestedNames(server.requests.slice(length), list)
  }

  test('load over the modal, unlike the ones that did', async () => {
    assert.deepEqual(await openModal(['stats']), ['chart', 'feed'])

    assert.equal(useModal().show.value, true)
    assert.deepEqual([currentPage().props.stats, currentPage().props.chart, currentPage().props.feed], [1, 2, 3])
    assert.equal(server.requests.filter(({ aborted }) => aborted).length, 2)
  })

  test('load over a modal that opens with only some of its props', async () => {
    const requested = await openModal(['stats'], {}, { only: ['_modal.props.lazy'] })

    assert.deepEqual(requested, ['chart', 'feed'])
    assert.deepEqual(requestedNames(server.requests, item), ['_modal.props.lazy'])
    assert.equal(useModal().show.value, true)
    assert.deepEqual([currentPage().props.chart, currentPage().props.feed], [2, 3])
  })

  test('are not requested again when all of them arrived', async () => {
    assert.deepEqual(await openModal(['stats', 'chart', 'feed']), [])
  })

  test('are all requested again when none of them arrived', async () => {
    assert.deepEqual(await openModal([]), ['stats', 'chart', 'feed'])
    assert.equal(currentPage().props.stats, 1)
  })

  test('load next to those of the modal', async () => {
    // The page and the modal both have props in the first group.
    const requested = await openModal([], { deferredProps: { first: ['_modal.props.lazy'] } })

    assert.deepEqual(requested, ['stats', 'chart', 'feed'])
    assert.deepEqual(requestedNames(server.requests, item), ['_modal.props.lazy'])
    assert.equal(currentPage().props._modal.props.lazy, 'lazy')
    assert.deepEqual([currentPage().props.stats, currentPage().props.chart], [1, 2])
  })

  test('are not requested again by going back and forward', async () => {
    await openModal(['stats'])
    server.respond = respondWith(['stats', 'chart', 'feed'])
    const requestedSince = (length) => server.requests.slice(length)
      .map((request) => `${relative(request.url)} ${request.headers['x-inertia-partial-data']}`)

    // The page that the modal opened over is restored as it was left, so Inertia itself
    // loads what had not arrived there.
    let { length } = server.requests
    isOpen = false
    await tab.go(-1)
    assert.deepEqual(requestedSince(length), ['/items?status=open chart', '/items?status=open feed'])

    length = server.requests.length
    await tab.go(1)
    assert.equal(tab.url, item)
    assert.deepEqual(requestedSince(length), [])
    assert.equal(currentPage().props.chart, 2)
  })
})

test('a part of another page that is loaded at the URL of the modal keeps the modal', async () => {
  await visit(item)
  const { key } = currentPage().props._modal

  server.respond = () => listPage(list, { props: { errors: {}, items: [1, 2] } })
  await visit(list, { only: ['items'], preserveUrl: true, preserveState: true, async: true })

  assert.equal(tab.url, item)
  assert.deepEqual(currentPage().props.items, [1, 2])
  assert.equal(currentPage().props._modal.key, key)
  assert.equal(useModal().show.value, true)
})

test('a form whose response is a page at the URL of the modal closes the modal', async () => {
  await visit(item)

  server.respond = () => listPage(item)
  await visit(item, { method: 'put' })

  assert.equal(tab.url, item)
  assert.ok(!currentPage().props._modal)
  assert.equal(useModal().show.value, false)
})

test('closing with a partial visit resets the page when it leads to another page', async () => {
  const other = `${origin}/items?status=closed`

  await visit(item)
  server.respond = () => listPage(list, { props: { errors: {}, items: [] } })
  assert.equal(await countMounts(() => close({ only: ['items'] })), 0)
  assert.ok(!currentPage().props._modal)

  server.respond = respond
  await visit(item)
  server.respond = () => listPage(other, { props: { errors: {}, items: [] } })
  assert.equal(await countMounts(() => close({ only: ['items'] })), 1)
  assert.ok(!currentPage().props._modal)
})

test('closing leads to the page behind the modal with the data it was loaded with', async () => {
  await visit(item)

  server.respond = partOfList
  await reload({ only: ['items'], data: { status: 'closed' } })

  const filtered = `${origin}/items?status=closed`
  assert.equal(await countMounts(close), 0)

  assert.equal(server.requests.at(-1).url, filtered)
  assert.ok(!currentPage().props._modal)

  // The entry the modal was opened from now shows the page with that data.
  assert.equal(tab.position, 1)
  assert.equal(tab.url, filtered)
  await tab.go(-1)
  assert.equal(tab.url, home)
})

test('a modal that replaces another one with a part of the props does not mix with it', async () => {
  server.respond = (request) => modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, forceBase: true, props: { a: 1, user: { id: 1, name: 'Ann' } } } },
  })
  await visit(item)

  server.respond = (request) => modalPage(request, {
    props: { errors: {}, _modal: { component: 'Task', baseUrl: list, props: { user: { id: 2 } } } },
  })
  await visit(task, { except: ['_modal.props.history'] })

  const { _modal: modal } = currentPage().props
  assert.equal(modal.component, 'Task')
  assert.deepEqual(modal.props, { user: { id: 2 } })
  assert.equal(modal.forceBase, undefined)
  assert.deepEqual(modal.closeURLs, [base])
})

test('modals that were prefetched with a part of their props do not mix with the one on the screen', async () => {
  const options = { except: ['_modal.props.history'] }

  await visit(item)
  server.respond = (request) => modalPage(request, {
    component: 'Items/Index',
    props: { errors: {}, _modal: { component: 'Task', baseUrl: base, props: { [relative(request.url)]: true } } },
  })
  currentPage().props._modal.props.item = 'old'

  for (const url of [task, `${origin}/tasks/6`]) {
    router.prefetch(url, options, { cacheFor: 60_000 })
    await settle()
  }

  await visit(task, options)
  assert.deepEqual(currentPage().props._modal.props, { [relative(task)]: true })
})

test('a prefetched modal is not used after the page behind it changed with validation errors', async () => {
  const requested = () => server.requests.filter(({ url }) => url === item).length

  router.prefetch(item, {}, { cacheFor: 60_000 })
  await settle()
  assert.equal(requested(), 1)

  server.respond = () => listPage(list, { props: { items: [1, 2], errors: { name: 'Required' } } })
  await visit(list, { method: 'post' })
  assert.deepEqual(currentPage().props.errors, { name: 'Required' })

  server.respond = respond
  await visit(item)
  assert.equal(requested(), 2)
  assert.deepEqual(currentPage().props.items, [1, 2])
})

test('closing leads to the fragment of the page behind the modal, also when a part of it loaded again', async () => {
  for (const status of ['open', 'closed']) {
    server.respond = (request) => request.url.startsWith(item) ? modalPage(request) : listPage(request.url)
    await visit(`${list}#archive`)
    await visit(item)
    server.respond = partOfList
    await reload({ only: ['items'], data: { status } })
    server.respond = (request) => listPage(request.url)
    await close()

    assert.equal(tab.url, `${origin}/items?status=${status}#archive`)
  }
})

test('a filter of the page behind a modal is kept by another modal that replaces it', async () => {
  const filtered = `${origin}/items?status=closed`

  await visit(item)
  server.respond = partOfList
  await reload({ only: ['items'], data: { status: 'closed' } })

  server.respond = respond
  await visit(task)
  server.respond = partOfList
  await close()

  assert.equal(server.requests.at(-1).url, filtered)
})

test('a modal that always closes to its base URL keeps doing so after a filter', async () => {
  server.respond = (request) => request.headers['x-inertia-partial-data']
    ? partOfList(request)
    : modalPage(request, {
      props: { errors: {}, _modal: { component: 'Dialog', baseUrl: list, forceBase: true, props: {} } },
    })
  await visit(item)
  await reload({ only: ['items'], data: { search: 'ann' } })

  server.respond = () => listPage()
  await close()

  assert.equal(server.requests.at(-1).url, list)
})

test('a modal that opens with only some of its props closes like any other', async () => {
  server.respond = (request) => request.url === list ? listPage() : partialModalPage(request)
  await visit(item, { only: ['_modal.props.item'] })
  assert.deepEqual(currentPage().props._modal.closeURLs, [list])

  await close()
  assert.equal(tab.url, list)
  assert.ok(!currentPage().props._modal)
})

test('a modal closes to its base URL when a partial reload brings `forceBase()`', async () => {
  await visit(item)
  assert.deepEqual(currentPage().props._modal.closeURLs, [list])

  server.respond = (request) => request.url === base ? listPage(base) : partialModalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, forceBase: true, props: { item: 'fresh' } } },
  })
  await reload({ only: ['_modal.props.item'] })
  assert.equal(currentPage().props._modal.props.item, 'fresh')

  await close()
  assert.equal(tab.url, base)
})

test('a modal closes when it opened by closing another one to a base URL that redirects', async () => {
  server.respond = (request) => request.url === list ? listPage() : modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, forceBase: true, props: {} } },
  })
  await visit(item)

  server.respond = (request) => request.url === list ? listPage() : modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: list, props: {} } },
    url: relative(task),
  })
  await close()
  assert.equal(tab.url, task)

  await close()
  assert.equal(tab.url, list)
  assert.ok(!currentPage().props._modal)
})

test('a modal that always closes to its base URL does so from a page at the same path', async () => {
  const base = `${origin}/items`

  server.respond = (request) => request.url === base ? listPage(base) : modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, forceBase: true, props: {} } },
  })
  await visit(item)

  assert.equal(await countMounts(close), 1)
  assert.equal(server.requests.at(-1).url, base)
})

test('big integers arrive in a modal, and in the page while a modal is open', async () => {
  const encoded = { $bigint: '9007199254740993' }

  server.respond = (request) => request.url === list
    ? listPage(list, { props: { errors: {}, items: [encoded] }, preserveBigIntegers: true })
    : modalPage(request, {
      props: { errors: {}, _modal: { component: 'Dialog', baseUrl: list, props: { id: encoded } } },
      preserveBigIntegers: true,
    })
  await visit(item)

  assert.equal(currentPage().props._modal.props.id, 9007199254740993n)

  await close()

  assert.deepEqual(currentPage().props.items, [9007199254740993n])

  // Without the option of Inertia, it is data like any other.
  server.respond = (request) => modalPage(request, {
    props: { errors: {}, _modal: { component: 'Dialog', baseUrl: list, props: { id: encoded } } },
  })
  await visit(item)

  assert.deepEqual(currentPage().props._modal.props.id, encoded)
})

test('the page behind a modal keeps its live props', async () => {
  const liveProps = { items: { channel: 'items' } }

  server.respond = (request) => request.url === list ? listPage(list, { liveProps }) : modalPage(request)
  await visit(home)
  await visit(list)
  await visit(item)

  assert.ok(currentPage().props._modal)
  assert.deepEqual(currentPage().liveProps, liveProps)
})

test('a modal does not load the deferred props of a modal that a partial visit closed', async () => {
  server.respond = (request) => request.headers['x-inertia-partial-data']
    ? partialModalPage(request)
    : modalPage(request, { deferredProps: { default: ['_modal.props.history'] } })
  await visit(item)
  server.respond = () => listPage(list, { props: { errors: {}, items: [1] } })
  await close({ except: ['filters'] })
  assert.ok(!currentPage().props._modal)

  server.respond = (request) => modalPage(request, {
    props: { errors: {}, _modal: { component: 'Task', baseUrl: list, props: { title: 'Task' } } },
  })
  server.requests = []
  await visit(task)

  assert.deepEqual(server.requests.map((request) => request.headers['x-inertia-partial-data']), [undefined])
  assert.deepEqual(currentPage().props._modal.props, { title: 'Task' })
})

test('a filter that was applied while a modal is open is kept by later reloads', async () => {
  const reloadedFrom = () => server.requests.at(-1).url

  await visit(item)

  server.respond = partOfList

  // Data that does not become a part of the URL is only for the visit itself.
  await reload({ only: ['items'], data: { page: 2 }, preserveUrl: true })
  assert.equal(reloadedFrom(), `${list}&page=2`)
  await reload({ only: ['items'] })
  assert.equal(reloadedFrom(), list)

  // The URL of the modal stays, since the filter is not for the modal.
  await reload({ only: ['items'], data: { status: 'closed' } })
  assert.equal(tab.url, item)
  assert.equal(tab.position, 2)
  await reload({ only: ['items'] })
  assert.equal(reloadedFrom(), `${origin}/items?status=closed`)

  // The data of the modal itself does not filter the page.
  server.respond = (request) => partialModalPage(request)
  await reload({ only: ['_modal.props.item'], data: { page: 3 } })
  assert.equal(tab.url, `${item}?page=3`)
  server.respond = partOfList
  await reload({ only: ['items'] })
  assert.equal(reloadedFrom(), `${origin}/items?status=closed`)
})

test('a filter that was applied while a modal is open outlasts a slower request', async () => {
  let answer

  await visit(item)
  server.respond = () => new Promise((resolve) => {
    answer = () => resolve(listPage(list, { props: { errors: {}, stats: 1 } }))
  })
  await reload({ only: ['stats'] })

  server.respond = partOfList
  await reload({ only: ['items'], data: { status: 'closed' } })
  answer()
  await settle()
  assert.equal(currentPage().props.stats, 1)
  await close()

  assert.equal(tab.url, `${origin}/items?status=closed`)
})

test('a filter that was applied while a modal is open can go back to the value in the URL of the modal', async () => {
  const filterBy = (status) => reload({ only: ['items'], data: { status } })
  const reloadedFrom = () => server.requests.at(-1).url

  await visit(`${item}?status=open&tab=a#top`)
  server.respond = partOfList
  await filterBy('closed')
  assert.equal(reloadedFrom(), `${origin}/items?status=closed`)
  assert.equal(tab.url, `${item}?tab=a&status=closed#top`)

  await reload({ only: ['items'] })
  assert.equal(reloadedFrom(), `${origin}/items?status=closed`)

  await filterBy('open')
  assert.equal(reloadedFrom(), list)
  assert.equal(useModal().show.value, true)
})

test('a refresh finds the modal at its latest URL, also when nothing but that changed', async () => {
  const remembered = () => JSON.parse(window.sessionStorage.getItem('inertia-modal-open'))

  await visit(item)
  assert.equal(remembered().url, item)

  // Such as a search in the modal with the same results. Inertia then keeps the modal it had.
  const { _modal: modal } = currentPage().props

  server.respond = (request) => partialModalPage(request, { props: { errors: {}, _modal: { component: 'Dialog', baseUrl: base, props: {} } } })
  await visit(`${item}?search=none`, { only: ['_modal.props.item'], preserveState: true, replace: true })

  assert.equal(currentPage().props._modal, modal)
  assert.equal(tab.url, `${item}?search=none`)
  assert.equal(remembered().url, tab.url)

  server.respond = respond
  await close()
  assert.equal(remembered(), null)
})

describe('a modal at the path of its page', () => {
  const tasks = `${origin}/tasks`
  const edit = `${tasks}?edit=1`

  beforeEach(async () => {
    server.respond = (request) => new URL(request.url).searchParams.has('edit') ? modalPage(request) : listPage(request.url)
    await visit(tasks)
    await visit(edit)
    assert.equal(useModal().show.value, true)
    server.requests = []
  })

  const requested = () => server.requests.map(({ url }) => relative(url))

  test('closes with a partial visit', async () => {
    await close({ only: ['items'] })

    assert.deepEqual(requested(), ['/tasks'])
    assert.equal(tab.url, tasks)
    assert.ok(!currentPage().props._modal)
  })

  test('closes with a partial visit to the page', async () => {
    await visit(`${tasks}?sort=name`, { only: ['items'] })

    assert.equal(tab.url, `${tasks}?sort=name`)
    assert.ok(!currentPage().props._modal)
  })

  test('stays open while props of the page load', async () => {
    await reload({ only: ['items'], data: { sort: 'name' } })

    assert.deepEqual(requested(), ['/tasks?sort=name'])
    assert.equal(tab.url, edit)
    assert.equal(useModal().show.value, true)
  })

  test('makes place for another one', async () => {
    const { key } = currentPage().props._modal

    await visit(`${tasks}?edit=2`, { only: ['_modal', 'items'] })

    assert.deepEqual(requested(), ['/tasks?edit=2', '/tasks'])
    assert.equal(tab.url, `${tasks}?edit=2`)
    assert.notEqual(currentPage().props._modal.key, key)
  })
})

test('a filter that was applied while a modal is open can be cleared', async () => {
  const reloadedFrom = () => server.requests.at(-1).url

  await visit(item)

  server.respond = partOfList
  await reload({ only: ['items'], data: { search: 'Ann' } })
  assert.equal(reloadedFrom(), `${list}&search=Ann`)

  await reload({ only: ['items'], data: { search: '' } })
  assert.equal(reloadedFrom(), `${list}&search=`)
  await reload({ only: ['items'] })
  assert.equal(reloadedFrom(), `${list}&search=`)
})

test('reloading a modal keeps it mounted, unlike opening it again', async () => {
  await visit(item)
  const { key } = currentPage().props._modal

  await reload()
  assert.equal(currentPage().props._modal.key, key)

  // Such as a search in the modal.
  await visit(`${item}?search=a`, { preserveState: true })
  assert.equal(currentPage().props._modal.key, key)

  await visit(item)
  assert.notEqual(currentPage().props._modal.key, key)
})

test('a prefetched modal opens over the page on the screen', async () => {
  const requested = () => server.requests.filter(({ url }) => url === item).length
  const prefetch = async () => {
    router.prefetch(item, {}, { cacheFor: 60_000 })
    await settle()
  }

  await prefetch()
  await visit(item)
  assert.equal(requested(), 1)
  await close()

  // From another page than the one it was prefetched on.
  await prefetch()
  await visit(home)
  await visit(item)
  assert.equal(currentPage().props._modal.closeURLs[0], home)
  assert.equal(currentPage().props._modal.backdropURL, '/')
  await close()

  // After the page that it was prefetched on has changed.
  await visit(list)
  await prefetch()
  server.respond = (request) => request.url === list ? listPage(list, { props: { items: [1, 2], errors: {} } }) : modalPage(request)
  await reload()
  await visit(item)
  assert.deepEqual(currentPage().props.items, [1, 2])
})

test('the history entry beneath gets the page that was loaded when closing', async () => {
  await visit(item)

  server.respond = () => listPage(list, { props: { items: [1, 2], errors: {} } })
  await close()
  assert.deepEqual(tab.state.page.props.items, [1, 2])

  server.respond = respond
  await visit(item)
  await tab.go(-1)
  assert.deepEqual(currentPage().props.items, [1, 2])
})

test('closing looks past history entries added by a reload of the modal', async () => {
  await visit(item)

  server.respond = (request) => partialModalPage(request)
  await visit(`${item}?page=2`, { only: ['_modal.props.item'], preserveState: true })
  assert.equal(tab.position, 3)

  server.respond = respond
  await visit(task)
  await close()

  assert.equal(tab.position, 1)
  assert.equal(tab.url, list)
})

test('modals in the history are remembered after a page refresh', async () => {
  await visit(item)
  await visit(task)

  const { dropModal } = await import('./core/modalHistory.js?refreshed')
  const { onSuccess } = dropModal(list, {})

  window.history.replaceState(tab.state, '', list)
  await onSuccess()

  assert.equal(tab.position, 1)
})

test('closing fires the navigate event once, before the callbacks', async () => {
  await visit(item)

  const calls = []
  const [detail, ...others] = await record('navigate', () => close({
    onSuccess: (page) => calls.push(page.url),
  }))

  assert.equal(detail.type, 'visit')
  assert.equal(detail.page.url, relative(list))
  assert.deepEqual(others, [])
  assert.deepEqual(calls, [relative(list)])
})

test('opening and closing modals keeps the page behind them mounted and scrolled', async () => {
  const positions = await tab.scrolledTo(async () => {
    const count = await countMounts(async () => {
      await visit(item)
      await visit(task, { headers: returnHere })
      await close()
      await close()
    })

    assert.equal(count, 0)
  })

  assert.equal(tab.url, list)
  assert.deepEqual(positions, [])
})

test('a visit to another page resets the page', async () => {
  const positions = await tab.scrolledTo(async () => {
    assert.equal(await countMounts(() => visit(home)), 1)
  })

  assert.deepEqual(positions, [[0, 0]])
})

test('a form in a modal that redirects to the page behind it keeps that page', async () => {
  await visit(item)

  server.respond = () => listPage()
  assert.equal(await countMounts(() => visit(item, { method: 'put' })), 0)
  assert.ok(!currentPage().props._modal)
})

test('closing a modal to another page resets the page', async () => {
  for (const page of [listPage(`${origin}/items?status=closed`), listPage(list, { component: 'Login' })]) {
    await visit(list)
    await visit(item)

    server.respond = () => page
    assert.equal(await countMounts(close), 1)

    server.respond = respond
  }
})

test('opening and closing a modal can still reset the page', async () => {
  const preserveState = () => false

  assert.equal(await countMounts(() => visit(item, { preserveState })), 1)
  assert.equal(await countMounts(() => close({ preserveState })), 1)
})

test('leave() accepts a plain `false` to reset the page and its scroll position', async () => {
  await visit(item)
  assert.equal(await countMounts(() => close({ preserveState: false })), 1)

  // Without the option, also when it is undefined, the page stays.
  await visit(item)
  assert.equal(await countMounts(() => close({ preserveState: undefined })), 0)
  assert.equal(await countMounts(() => visit(item, { preserveState: undefined })), 0)
  assert.deepEqual(await tab.scrolledTo(() => close({ preserveScroll: undefined })), [])

  await visit(item)
  assert.deepEqual(await tab.scrolledTo(() => close({ preserveScroll: false })), [[0, 0]])
})

// `infiniteScroll.test.js` covers lists that loaded more than the response has.
test('closing a modal starts infinite scroll over', async () => {
  const scrollProps = { items: { pageName: 'page', previousPage: null, nextPage: 2, currentPage: 1, reset: false } }
  const remembered = 'inertia:infinite-scroll-data:items'
  const closeThrough = {
    'leave()': () => close(),
    'leave() with state': () => close({ preserveState: true }),
    form: () => visit(item, { method: 'put', preserveState: true }),
  }

  for (const [name, closeModal] of Object.entries(closeThrough)) {
    server.respond = (request) => request.url === list ? listPage(list, { scrollProps }) : modalPage(request)
    await visit(list)
    router.remember({ nextPage: 4, lastLoadedPage: 1 }, remembered)
    router.remember('kept', 'search')
    await settle()

    await visit(item)
    assert.equal(currentPage().scrollProps.items.reset, false)
    assert.ok(router.restore(remembered))

    server.respond = () => listPage(list, { scrollProps })
    await closeModal()
    assert.equal(tab.url, list)
    assert.equal(currentPage().scrollProps.items.reset, true, name)
    assert.deepEqual(tab.state.page.rememberedState, { search: 'kept' }, name)
  }
})

test('remembered state is only carried over to a modal', async () => {
  router.remember({ search: 'a' }, 'filters')
  await settle()

  await visit(item)
  assert.deepEqual(router.restore('filters'), { search: 'a' })

  await visit(home)
  assert.deepEqual(tab.state.page.rememberedState, {})
})

test('the history is encrypted when the page behind a modal or the modal asks for that', async () => {
  await tab.withEncryption(async (isEncrypted) => {
    for (const [ofPage, ofModal] of [[true, false], [false, true], [false, false]]) {
      server.respond = (request) => {
        if (request.url !== list) {
          return modalPage(request, { encryptHistory: ofModal })
        }

        return { ...(request.headers['x-inertia-partial-data'] ? partOfList(request) : listPage()), encryptHistory: ofPage }
      }

      await visit(home)
      await visit(list)
      assert.equal(await isEncrypted(), ofPage)

      await visit(item)
      assert.equal(await isEncrypted(), ofPage || ofModal)

      await reload({ only: ['items'] })
      assert.equal(await isEncrypted(), ofPage || ofModal)

      // This leaves the history alone, until something is remembered.
      await visit(list, { only: ['items'], preserveUrl: true, preserveState: true })
      router.remember('typed', 'draft')
      assert.equal(await isEncrypted(), ofPage || ofModal)
    }
  })
})

test('props of the page that get merged are left alone by modals', async () => {
  const props = { errors: {}, items: [1, 2], filters: { tags: ['a'] } }

  server.respond = (request) => {
    if (request.url === list) {
      return listPage(list, { props, mergeProps: ['items'], deepMergeProps: ['filters'] })
    }

    return request.headers['x-inertia-partial-data'] === '_modal.props.item'
      ? partialModalPage(request)
      : modalPage(request)
  }

  await visit(list)
  await visit(item, { only: ['_modal'] })
  await visit(task, { only: ['_modal'] })
  await visit(task, { only: ['_modal.props.item'] })

  assert.equal(currentPage().props._modal.props.item, 'fresh')
  assert.deepEqual(currentPage().props.items, [1, 2])
  assert.deepEqual(currentPage().props.filters, { tags: ['a'] })
})

test('a partial modal reload does not fire the previous flash again', async () => {
  const options = { method: 'put', only: ['_modal.props.item'], preserveState: true }

  await visit(item)

  server.respond = (request) => partialModalPage(request, { flash: { toast: 'Saved' } })
  const [{ flash }] = await record('flash', () => visit(item, options))
  assert.deepEqual(flash, { toast: 'Saved' })

  server.respond = (request) => partialModalPage(request)
  assert.deepEqual(await record('flash', () => visit(item, options)), [])
  assert.deepEqual(currentPage().flash, {})
  assert.equal(currentPage().props._modal.props.item, 'fresh')
})

test('loading deferred modal props keeps the current flash without firing it again', async () => {
  server.respond = (request) => request.headers['x-inertia-partial-data']
    ? partialModalPage(request)
    : modalPage(request, {
      flash: { toast: 'Saved' },
      deferredProps: { default: ['_modal.props.item'] },
    })

  const fired = await record('flash', () => visit(item))

  assert.equal(server.requests.length, 2)
  assert.equal(fired.length, 1)
  assert.equal(currentPage().props._modal.props.item, 'fresh')
  assert.deepEqual(currentPage().flash, { toast: 'Saved' })
})
