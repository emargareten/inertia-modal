import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Modals that use `refreshPage()`, also together with `forceBase()`. The browser loads the
// page behind them after they open.
const { createInertiaApp, router, usePage } = await import('@inertiajs/vue3')
const { h, onMounted, ref } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

const list = `${origin}/items`
const item = `${origin}/items/1`
const people = `${origin}/people`

let listsMounted = 0
let modalsMounted = 0
let current

// What the user typed on the page, which Inertia doesn't know of.
let search

const Index = {
  props: ['items', 'stats', 'status'],
  setup(props) {
    search = ref('')
    onMounted(() => listsMounted++)

    return () => h('p', ['items', props.items, props.stats, props.status, search.value, usePage().flash.message].filter(Boolean).join(' '))
  },
}

const People = { render: () => h('p', ['people', usePage().flash.message].filter(Boolean).join(' ')) }

const Show = {
  props: ['title', 'history'],
  setup(props) {
    current = useModal()
    onMounted(() => modalsMounted++)

    return () => h('dialog', [props.title, props.history, current.show.value ? '' : 'hidden'].filter(Boolean).join(' '))
  },
}

const Failed = { render: () => h('p', 'failed') }

const pages = { Error: Failed, 'Items/Index': Index, 'Items/Show': Show, People }

const path = (url) => url.replace(origin, '')

const page = (component, url, props = {}, rest = {}) => ({
  component, props: { errors: {}, ...props }, url: path(url), version: null, ...rest,
})

/** What the server answers for a modal. */
const modalResponse = ({ url, headers }, { base, refreshes = true, shared = {}, ...rest } = {}) => {
  const isDirect = Boolean(headers['x-inertia-modal-direct'])

  return {
    ...(!isDirect && { header: 'x-inertia-modal' }),
    ...page('Items/Show', url, {
      ...shared,
      _modal: {
        component: 'Items/Show',
        baseUrl: base ?? list,
        props: { title: path(url) },
        ...(base && { forceBase: true }),
        ...(refreshes && { refreshPage: true }),
        ...(isDirect && { direct: true }),
      },
    }),
    ...rest,
  }
}

let responses

// The number of times that the server rendered the list.
let version

const listPage = ({ url }) => page('Items/Index', url, { items: `v${++version}` })

server.respond = (request) => (responses[request.url.replace(/\?.*/, '')] ?? modalResponse)(request)

/** Have a response wait until the test wants it to arrive. */
const holdBack = (url) => {
  const respond = responses[url]
  const waiting = []

  responses[url] = (request) => new Promise((resolve) => waiting.push(() => resolve(respond(request))))

  return async () => {
    waiting.splice(0).forEach((release) => release())
    await settle()
  }
}

/** What the user sees, without a dialog that would be fading out. */
const shows = () => screen.innerHTML.replace(/<!---->|<dialog>[^<]* hidden<\/dialog>/g, '')

const requested = () => server.requests.map(({ url }) => path(url))

// Older versions of Inertia cancel the request for the page when the modal closes.
const answered = () => server.requests.filter(({ aborted }) => !aborted).map(({ url }) => path(url))

const visit = async (url, options) => {
  router.visit(url, options)
  await settle()
}

const close = async () => {
  current.leave()
  await settle()
}

const listen = (event) => {
  const heard = []
  const stop = router.on(event, (fired) => heard.push(fired.detail))

  return { heard, stop }
}

await createInertiaApp({
  page: page('People', people),
  progress: false,
  resolve: (name) => pages[name],
  setup: ({ App, props, plugin }) => createAppOnScreen({ render: () => h(App, props) }).use(plugin).use(modal).mount(screen),
})
await settle()

/** Start each test on a page of its own, with nothing requested yet. */
const startAt = async (url) => {
  await visit(url)
  server.requests.length = 0
  listsMounted = 0
  modalsMounted = 0
}

beforeEach(async () => {
  version = 0
  responses = { [list]: listPage, [people]: () => page('People', people) }
  await visit(people)
  await startAt(list)
  tab.loaded.length = 0
})

test('the page behind the modal loads again once the modal is open, and keeps its state', async () => {
  const release = holdBack(list)
  const position = tab.position

  search.value = 'typed'
  await visit(item)

  assert.equal(shows(), '<p>items v1 typed</p><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)

  assert.deepEqual(await tab.scrolledTo(release), [])

  assert.equal(shows(), '<p>items v2 typed</p><dialog>/items/1</dialog>')
  assert.deepEqual([listsMounted, modalsMounted], [0, 1])
  assert.deepEqual(requested(), ['/items/1', '/items'])
  assert.equal(tab.url, item)
  assert.equal(tab.position, position + 1)

  // Going back to the modal has nothing left to load.
  assert.equal(tab.state.page.props._modal.refresh, undefined)
  assert.equal(tab.state.page.props._modal.refreshPage, undefined)

  responses[list] = listPage
  await close()

  assert.equal(shows(), '<p>items v3 typed</p>')
  assert.equal(tab.url, list)
  assert.equal(tab.position, position)
})

test('the page behind the modal keeps its filter', async () => {
  await startAt(`${list}?status=done`)
  await visit(item)

  assert.deepEqual(requested(), ['/items/1', '/items?status=done'])

  await close()

  assert.equal(tab.url, `${list}?status=done`)
})

test('the page of the base URL takes the place of another page, and the modal stays open', async () => {
  await startAt(people)
  responses[item] = (request) => modalResponse(request, { base: list })

  const release = holdBack(list)

  await visit(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')

  assert.deepEqual(await tab.scrolledTo(release), [[0, 0]])

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.equal(modalsMounted, 1)
  assert.equal(tab.url, item)
  assert.equal(tab.state.page.component, 'Items/Index')

  // Props of the page load from its own URL.
  responses[list] = (request) => page('Items/Index', request.url, { items: 'reloaded' })
  router.reload({ only: ['items'] })
  await settle()

  assert.equal(requested().at(-1), '/items')
  assert.equal(shows(), '<p>items reloaded</p><dialog>/items/1</dialog>')

  await close()

  assert.equal(tab.url, list)
  assert.equal(shows(), '<p>items reloaded</p>')
})

test('the page of the base URL starts from scratch when only its filter differs', async () => {
  search.value = 'typed'
  responses[item] = (request) => modalResponse(request, { base: `${list}?status=done` })
  await visit(item)

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.deepEqual([listsMounted, modalsMounted], [1, 1])

  await close()

  assert.equal(tab.url, `${list}?status=done`)
})

test('the page of the base URL keeps its state when it is already on the screen', async () => {
  search.value = 'typed'
  responses[item] = (request) => modalResponse(request, { base: list })
  await visit(item)

  assert.equal(shows(), '<p>items v2 typed</p><dialog>/items/1</dialog>')
  assert.equal(listsMounted, 0)
})

test('a base URL that is a modal itself is there when the modal on top closes', async () => {
  const task = `${origin}/tasks/5`

  await startAt(people)
  responses[task] = (request) => modalResponse(request, { base: item })
  responses[item] = (request) => modalResponse(request, { refreshes: false })
  await visit(task)

  assert.equal(shows(), '<p>items v2</p><dialog>/tasks/5</dialog>')
  assert.deepEqual(requested(), ['/tasks/5', '/items/1', '/items'])
  assert.equal(modalsMounted, 1)

  await close()

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)

  await close()

  assert.equal(shows(), '<p>items v3</p>')
  assert.equal(tab.url, list)
})

test('a base URL that is a modal itself gets its own page when the modal on top closes before it is there', async () => {
  const task = `${origin}/tasks/5`
  const answer = (request) => modalResponse(request, { refreshes: false })

  await startAt(people)
  responses[task] = (request) => modalResponse(request, { base: item })
  responses[item] = answer
  const release = holdBack(item)

  await visit(task)
  responses[item] = answer
  await close()
  await release()

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.deepEqual(new Set(requested()), new Set(['/tasks/5', '/items/1', '/items']))

  await close()

  assert.equal(shows(), '<p>items v3</p>')
  assert.equal(tab.url, list)
})

test('flash data shows once, and stays when the same page loads again', async () => {
  const { heard, stop } = listen('flash')

  responses[item] = (request) => modalResponse(request, { flash: { message: 'Saved' } })
  await visit(item)

  assert.equal(shows(), '<p>items v2 Saved</p><dialog>/items/1</dialog>')
  assert.deepEqual(heard, [{ flash: { message: 'Saved' } }])

  await startAt(people)
  heard.length = 0

  // The page that shows it is not there yet.
  const release = holdBack(list)

  responses[item] = (request) => modalResponse(request, { base: list, flash: { message: 'Accepted' } })
  await visit(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')
  assert.deepEqual(heard, [])

  await release()
  stop()

  assert.equal(shows(), '<p>items v3 Accepted</p><dialog>/items/1</dialog>')
  assert.deepEqual(heard, [{ flash: { message: 'Accepted' } }])
})

test('the page gets data that was flashed for the modal, and nothing old from before', async () => {
  const sharedProps = ['errors', 'status']

  responses[list] = ({ url }) => page('Items/Index', url, { items: '', stats: null, status: null }, { sharedProps })
  responses[item] = (request) => modalResponse(request, { shared: { status: 'Saved' }, sharedProps })
  router.replaceProp('items', 'old')
  router.replaceProp('stats', 'old')
  await settle()
  await visit(item)

  assert.equal(shows(), '<p>items Saved</p><dialog>/items/1</dialog>')
})

test('a prop that is shared once stays, and the server does not have to send it again', async () => {
  let sent = 0

  /** Answers like Laravel, which leaves out the prop when the browser says that it has it. */
  const sharing = (respond) => (request) => {
    const response = respond(request)
    const isKnown = request.headers['x-inertia-except-once-props']?.split(',').includes('countries')

    response.onceProps = { countries: { prop: 'countries', expiresAt: null } }
    response.sharedProps = ['errors', 'countries']

    if (!isKnown) {
      sent++
      response.props.countries = ['Italy']
    }

    return response
  }
  const countries = () => usePage().props.countries

  responses[list] = sharing(listPage)
  responses[item] = sharing((request) => modalResponse(request))
  await startAt(`${list}?page=2`)
  await visit(item)

  assert.equal(shows(), '<p>items v3</p><dialog>/items/1</dialog>')
  assert.deepEqual(countries(), ['Italy'])

  await close()

  assert.deepEqual(countries(), ['Italy'])
  assert.equal(sent, 1)

  // Like a full page load, where the browser has nothing yet.
  const nothing = { onceProps: undefined, sharedProps: undefined, deferredProps: undefined, flash: undefined }

  router.push({ ...nothing, ...responses[item]({ url: item, headers: { 'x-inertia-modal-direct': 'true' } }), header: undefined })
  await settle()

  assert.match(shows(), /^<p>items v\d<\/p><dialog>\/items\/1<\/dialog>$/)
  assert.deepEqual(countries(), ['Italy'])
  assert.equal(sent, 2)
})

test('the page loads its deferred props again', async () => {
  responses[list] = ({ url, headers }) => headers['x-inertia-partial-data']
    ? page('Items/Index', url, { stats: `stats ${version}` })
    : page('Items/Index', url, { items: `v${++version}` }, { deferredProps: { default: ['stats'] } })
  await startAt(list)
  await visit(item)

  assert.equal(shows(), '<p>items v3 stats 3</p><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items/1', '/items', '/items'])
})

test('closing the modal before the page arrives waits for that answer', async () => {
  const release = holdBack(list)

  await visit(item)
  current.leave()
  await settle()
  await release()

  assert.match(shows(), /^<p>items v[23]<\/p>$/)
  assert.equal(tab.url, list)
  assert.deepEqual(answered(), ['/items/1', '/items'])
})

test('leaving before the page arrives loads it when the user comes back', async () => {
  await startAt(people)
  responses[item] = (request) => modalResponse(request, { base: list })

  const release = holdBack(list)

  await visit(item)
  await visit(people)
  await release()

  assert.equal(shows(), '<p>people</p>')

  responses[list] = listPage
  await tab.go(-1)

  assert.match(shows(), /^<p>items v\d<\/p><dialog>\/items\/1<\/dialog>$/)
  assert.equal(tab.url, item)
})

test('another modal can open before the page arrives, which then shows behind that one', async () => {
  await startAt(people)
  responses[item] = (request) => modalResponse(request, { base: list })

  const release = holdBack(list)

  await visit(item)
  responses[`${origin}/items/2`] = (request) => modalResponse(request, { refreshes: false })
  await visit(`${origin}/items/2`)

  assert.equal(shows(), '<p>people</p><dialog>/items/2</dialog>')

  await release()

  assert.match(shows(), /^<p>items v\d<\/p><dialog>\/items\/2<\/dialog>$/)

  // Inertia cancels the first request when the URL changes.
  assert.deepEqual(requested(), ['/items/1', '/items', '/items/2', '/items'])
})

test('a form in the modal loads the page again, and reloading the modal does not', async () => {
  await visit(item)
  router.post(item)
  await settle()

  assert.equal(shows(), '<p>items v3</p><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items/1', '/items', '/items/1', '/items'])

  router.reload()
  await settle()

  assert.deepEqual(requested().slice(4), ['/items/1'])
})

test('a form that is sent before the page arrives gets the page from after it', async () => {
  const release = holdBack(list)

  await visit(item)
  responses[item] = (request) => modalResponse(request, { refreshes: false })
  router.reload()
  await settle()

  assert.equal(shows(), '<p>items v1</p><dialog>/items/1</dialog>')

  // The modal changed, while the page is still on its way.
  await release()

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')

  responses[item] = modalResponse
  router.post(item)
  await settle()
  router.post(item)
  await settle()
  await release()

  // The answer from before the last form is not used.
  assert.equal(shows(), '<p>items v4</p><dialog>/items/1</dialog>')
})

test('deferred props of the modal arrive after the page behind it was replaced', async () => {
  await startAt(people)
  responses[item] = (request) => request.headers['x-inertia-partial-data']
    ? { header: 'x-inertia-modal', ...page('People', item, { _modal: { component: 'Items/Show', props: { history: 'history' } } }) }
    : modalResponse(request, { base: list, deferredProps: { default: ['_modal.props.history'] } })

  const respond = responses[item]
  let release

  responses[item] = (request) => {
    if (request.headers['x-inertia-partial-data']) {
      return new Promise((resolve) => {
        release = () => resolve(respond(request))
      })
    }

    return respond(request)
  }

  await visit(item)

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')

  release()
  await settle()

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1 history</dialog>')
  assert.deepEqual(requested().sort(), ['/items', '/items/1', '/items/1'])
})

test('a modal that was prefetched loads the page again once it opens', async () => {
  router.prefetch(item, {}, { cacheFor: '1m' })
  await settle()

  assert.deepEqual(requested(), ['/items/1'])

  await visit(item)

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items/1', '/items'])
})

test('a filter that the modal sets before the page arrives stays', async () => {
  responses[list] = ({ url }) => page('Items/Index', url, { items: new URL(url).searchParams.get('status') ?? 'all' })

  const release = holdBack(list)

  await visit(item)
  responses[item] = ({ url, headers }) => ({ header: 'x-inertia-modal', ...page(headers['x-inertia-partial-component'], url) })
  router.reload({ only: ['items'], data: { status: 'done' } })
  await settle()
  await release()
  await release()

  assert.equal(shows(), '<p>items done</p><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)

  await release()
  current.leave()
  await settle()
  await release()

  assert.equal(tab.url, `${list}?status=done`)
})

test('a filter that the modal sets before the page of its base URL arrives is for that page', async () => {
  await startAt(people)
  responses[list] = ({ url }) => page('Items/Index', url, { items: new URL(url).searchParams.get('status') ?? 'all' })
  responses[item] = (request) => modalResponse(request, { base: list })

  const release = holdBack(list)

  await visit(item)
  responses[item] = ({ url, headers }) => ({ header: 'x-inertia-modal', ...page(headers['x-inertia-partial-component'], url) })
  router.reload({ only: ['items'], data: { status: 'done' } })
  await settle()
  await release()

  assert.equal(shows(), '<p>items done</p><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)
  assert.ok(!requested().some((url) => url.startsWith('/people')))
})

test('the page on the screen shows the flash data when the page of the base URL fails', async () => {
  const { heard, stop } = listen('flash')
  const stopDialog = router.on('httpException', (event) => event.preventDefault())

  await startAt(people)
  responses[list] = () => ({ ...page('Error', list), status: 403 })
  responses[item] = (request) => modalResponse(request, { base: list, flash: { message: 'Accepted' } })
  await visit(item)
  stop()
  stopDialog()

  assert.equal(shows(), '<p>people Accepted</p><dialog>/items/1</dialog>')
  assert.deepEqual(heard, [{ flash: { message: 'Accepted' } }])
  assert.equal(tab.state.page.props._modal.flash, undefined)
})

test('deferred props of the page from before do not end up in the page of the base URL', async () => {
  const waiting = {}

  // Builds the answer when the request arrives, and sends it when the test wants.
  responses[list] = ({ url, headers }) => {
    const status = new URL(url).searchParams.get('status')

    return headers['x-inertia-partial-data']
      ? new Promise((resolve) => {
        waiting[status] = async () => {
          resolve(page('Items/Index', url, { stats: `${status} stats` }))
          await settle()
        }
      })
      : page('Items/Index', url, { items: status }, { deferredProps: { default: ['stats'] } })
  }
  responses[item] = (request) => modalResponse(request, { base: `${list}?status=done` })
  await startAt(`${list}?status=open`)
  await visit(item)

  assert.equal(shows(), '<p>items done</p><dialog>/items/1</dialog>')

  await waiting.open()

  assert.equal(shows(), '<p>items done</p><dialog>/items/1</dialog>')

  await waiting.done()

  assert.equal(shows(), '<p>items done done stats</p><dialog>/items/1</dialog>')
})

test('an error page of the app does not replace the modal and the page', async () => {
  const { heard, stop } = listen('httpException')

  search.value = 'typed'

  for (const base of [undefined, list]) {
    responses[list] = ({ url }) => ({ ...page('Error', url, { status: 403 }), status: 403 })
    responses[item] = (request) => modalResponse(request, { base })
    server.requests.length = 0
    await visit(item)

    assert.equal(shows(), '<p>items v1 typed</p><dialog>/items/1</dialog>')
    assert.equal(tab.url, item)
    assert.deepEqual(requested(), ['/items/1', '/items'])
    assert.equal(tab.state.page.props._modal.refresh, undefined)
  }

  stop()

  // The app can still tell the user.
  assert.deepEqual(heard.map(({ response }) => [response.status, response.data.props.status]), [[403, 403], [403, 403]])
})

test('the modal and the page stay when the page fails to load again', async () => {
  const { heard, stop } = listen('httpException')
  const stopDialog = router.on('httpException', (event) => event.preventDefault())
  const ofNetwork = listen('networkError')
  const stopThrowing = router.on('networkError', (event) => event.preventDefault())

  for (const failure of [{ ...page('Error', list), status: 403 }, { headers: { 'content-type': 'text/html' }, status: 500 }, new Error('offline')]) {
    responses[list] = () => failure
    await visit(item)

    // The modal changes without asking for the page again.
    router.replaceProp('_modal.props.title', 'changed')
    await settle()

    assert.equal(shows(), '<p>items v1</p><dialog>changed</dialog>')
    assert.equal(tab.url, item)
    assert.equal(tab.state.page.props._modal.refresh, undefined)
    assert.deepEqual(requested(), ['/items/1', '/items'])

    responses[list] = ({ url }) => page('Items/Index', url, { items: 'v1' })
    await close()
    server.requests.length = 0
  }

  for (const stopListening of [stop, stopDialog, ofNetwork.stop, stopThrowing]) {
    stopListening()
  }

  assert.deepEqual(heard.map(({ response }) => response.status), [403, 500])
  assert.equal(ofNetwork.heard.length, 1)
  assert.deepEqual(tab.loaded, [])
})

test('the browser goes where the page sends it, but stays at the modal for new assets', async () => {
  const answers = [
    // The server asks to load the URL of the request in full.
    [{ 'x-inertia-location': list }, item],
    [{ 'x-inertia-location': 'https://login.test/' }, 'https://login.test/'],
    // Laravel leaves a redirect to a fragment to the client.
    [{ 'x-inertia-redirect': 'https://login.test/#form' }, 'https://login.test/#form'],
  ]

  for (const [headers, loaded] of answers) {
    responses[list] = () => ({ headers, status: 409 })
    await visit(item)

    assert.deepEqual(tab.loaded.splice(0), [loaded])
    assert.deepEqual(requested(), ['/items/1', '/items'])
    assert.equal(tab.url, item)

    responses[list] = listPage
    await startAt(list)
  }

  responses[list] = () => ({ headers: { 'x-inertia-redirect': `${people}#staff` }, status: 409 })
  await visit(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')
  assert.deepEqual(tab.loaded, [])
})

test('a page that redirects shows where it leads to behind the modal', async () => {
  // The browser follows the redirect by itself.
  responses[list] = () => page('People', people)
  await visit(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')

  await close()

  assert.equal(tab.url, people)
})

test('a modal that is opened directly only loads the page behind it once', async () => {
  router.push({ ...modalResponse({ url: item, headers: { 'x-inertia-modal-direct': 'true' } }), header: undefined })
  await settle()

  assert.equal(shows(), '<p>items v2</p><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items'])
  assert.equal(tab.state.page.props._modal.refreshPage, undefined)
})
