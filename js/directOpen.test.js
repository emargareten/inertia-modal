import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Its own app, which starts at the URL of a modal. The browser then only has that modal, and
// loads the page behind it.
const { createInertiaApp, http, router, usePage, useRemember } = await import('@inertiajs/vue3')
const { h, nextTick, onMounted, ref } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

const list = `${origin}/items`
const item = `${origin}/items/1`
const people = `${origin}/people`
const login = `${origin}/login`

const Layout = { render() { return h('main', [this.$slots.default(), usePage().flash.message]) } }

const Index = {
  layout: Layout,
  props: ['items', 'stats', 'user'],
  render() { return h('p', ['items', this.items, this.stats, this.user].filter(Boolean).join(' ')) },
}

let current
let draft
let modalsMounted = 0

const Show = {
  props: ['title', 'history', 'stats'],
  setup(props) {
    current = useModal()
    draft = useRemember(ref(''), 'draft')
    onMounted(() => modalsMounted++)

    return () => h('dialog', [props.title, props.history, current.show.value ? '' : 'hidden'].filter(Boolean).join(' '))
  },
}

const pages = { 'Items/Index': Index, 'Items/Show': Show, People: { render: () => h('p', 'people') } }

const path = (url) => url.replace(origin, '')

const page = (component, url, props = {}, rest = {}) => ({
  component, props: { errors: {}, ...props }, url: path(url), version: null, ...rest,
})

let keys = 0

/** The first page when a modal is opened directly, with the key that it gets before the app mounts. */
const directPage = (url, { baseUrl = list, props = {}, shared = {}, flash, ...rest } = {}) => page('Items/Show', url, {
  ...shared,
  _modal: {
    component: 'Items/Show',
    key: `modal-${++keys}`,
    baseUrl,
    props: { title: path(url), ...props },
    direct: true,
    ...(flash && { flash }),
  },
}, rest)

/** The response for a modal that opens from a page. */
const modalResponse = ({ url }, rest = {}) => ({
  header: 'x-inertia-modal',
  ...page('Items/Show', url, {
    _modal: {
      component: 'Items/Show',
      baseUrl: list,
      props: { title: path(url) },
    },
  }),
  ...rest,
})

/** The response with only some props of the modal, such as its deferred ones. */
const partialResponse = ({ url, headers }, props) => ({
  header: 'x-inertia-modal',
  ...page(headers['x-inertia-partial-component'], url, { _modal: { component: 'Items/Show', baseUrl: list, props } }),
})

let responses

const listPage = () => page('Items/Index', list, { items: 'A B' })

beforeEach(() => {
  responses = { [list]: listPage, [people]: () => page('People', people) }
  server.requests.length = 0
  tab.loaded.length = 0
  modalsMounted = 0
})

server.respond = (request) => (responses[request.url.replace(/\?.*/, '')] ?? modalResponse)(request)

/** Have a response wait until the test wants it to arrive. */
const holdBack = (url) => {
  const respond = responses[url] ?? modalResponse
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

// Unlike a full page load, `router.push()` keeps what it does not get from the page before.
const nothing = Object.fromEntries(
  ['deferredProps', 'initialDeferredProps', 'sharedProps', 'scrollProps', 'onceProps', 'rescuedProps', 'encryptHistory', 'flash'].map((key) => [key, undefined]),
)

/** Show the page of a modal that is opened directly, like a full page load does. */
const open = async (url, options) => {
  router.push({ ...nothing, ...directPage(url, options) })
  await settle()
}

test('a modal that is opened directly shows first, and the page behind it once that has loaded', async () => {
  const release = holdBack(list)

  window.history.replaceState(null, '', item)

  await createInertiaApp({
    page: directPage(item, { props: { history: undefined }, deferredProps: { default: ['_modal.props.history'] } }),
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ App, props, plugin }) => createAppOnScreen({ render: () => h(App, props) }).use(plugin).use(modal).mount(screen),
  })
  responses[item] = (request) => partialResponse(request, { history: 'history' })
  await settle()

  assert.equal(shows(), '<dialog>/items/1 history</dialog>')
  assert.equal(tab.url, item)

  await release()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1 history</dialog>')
  assert.equal(tab.url, item)
  assert.equal(tab.position, 0)
  assert.equal(modalsMounted, 1)

  const [{ headers }] = server.requests.filter(({ url }) => url === list)

  assert.equal(headers['x-inertia-modal-direct'], 'true')
  assert.equal(headers['x-inertia-modal-backdrop'], undefined)

  // Going back to the modal shows both at once.
  assert.equal(tab.state.page.component, 'Items/Index')
  assert.equal(tab.state.page.props._modal.direct, undefined)

  current.leave()
  await settle()
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main>')
  assert.equal(tab.url, list)
})

test('the page behind the modal loads its own deferred props, and the modal its own', async () => {
  responses[list] = ({ headers }) => headers['x-inertia-partial-data']
    ? page('Items/Index', list, { stats: 'stats' })
    : page('Items/Index', list, { items: 'A' }, { deferredProps: { default: ['stats'] } })
  responses[item] = (request) => partialResponse(request, { history: 'history' })

  const release = holdBack(item)

  await open(item, { deferredProps: { default: ['_modal.props.history'] } })

  assert.equal(shows(), '<main><p>items A stats</p></main><dialog>/items/1</dialog>')

  // This was requested before the page behind the modal arrived.
  await release()

  assert.equal(shows(), '<main><p>items A stats</p></main><dialog>/items/1 history</dialog>')
  assert.deepEqual(requested().sort(), ['/items', '/items', '/items/1'])
})

test('the page keeps the shared props that it sets itself, and gets what only the modal has', async () => {
  const props = async (ofModal, ofPage) => {
    responses[list] = () => page('Items/Index', list, ofPage, { sharedProps: Object.keys(ofModal) })
    await open(item, { shared: ofModal, sharedProps: Object.keys(ofModal) })

    const { errors, _modal, ...shown } = usePage().props

    return shown
  }

  // The page sets a title, turns something off, and adds to the user.
  assert.deepEqual(
    await props(
      { title: 'App', sidebar: true, auth: { user: { name: 'Ann' } }, links: ['a', 'b'] },
      { title: 'Items', sidebar: false, auth: { user: { name: 'Ann' }, can: ['edit'] }, links: ['c'] },
    ),
    { title: 'Items', sidebar: false, auth: { user: { name: 'Ann' }, can: ['edit'] }, links: ['c'] },
  )

  // Data that was flashed to the session is only there for the first of the two responses.
  assert.deepEqual(
    await props(
      { status: 'Saved', flash: { message: 'Saved', type: 'info', ids: [1] }, old: { name: 'Ann' } },
      { status: null, flash: { message: null, type: 'info', ids: [] }, old: {} },
    ),
    { status: 'Saved', flash: { message: 'Saved', type: 'info', ids: [1] }, old: { name: 'Ann' } },
  )

  // Also next to something that differs by page.
  assert.deepEqual(
    await props(
      { app: { flash: { message: 'Saved' }, route: { name: 'items.show' } } },
      { app: { flash: { message: null }, route: { name: 'items.index' } } },
    ),
    { app: { flash: { message: 'Saved' }, route: { name: 'items.index' } } },
  )

  // Another user, who has no picture and may do nothing.
  assert.deepEqual(
    await props(
      { user: { id: 1, picture: 'ann.png' }, auth: { user: { id: 1 }, can: ['edit'] } },
      { user: { id: 2, picture: null }, auth: { user: { id: 2 }, can: [] } },
    ),
    { user: { id: 2, picture: null }, auth: { user: { id: 2 }, can: [] } },
  )
})

test('shared props that changed while the page was loading stay', async () => {
  const sharedProps = ['errors', 'cart', 'auth']
  const before = { cart: 0, auth: { user: { name: 'Ann' }, unread: 3 } }

  responses[list] = () => page('Items/Index', list, { ...before, auth: { ...before.auth, can: ['edit'] } }, { sharedProps })

  const release = holdBack(list)

  await open(item, { shared: before, sharedProps })
  responses[item] = () => ({ header: 'x-inertia-modal', ...directPage(item, { shared: { ...before, cart: 1, errors: { name: 'Required' } }, sharedProps }) })
  router.post(item)
  await settle()
  router.replaceProp('auth.unread', 0)
  await release()

  const { _modal, ...shown } = usePage().props

  assert.deepEqual(shown, { errors: { name: 'Required' }, cart: 1, auth: { user: { name: 'Ann' }, unread: 0, can: ['edit'] } })
})

test('props that the modal changes before the page is there do not replace those of the page', async () => {
  const release = holdBack(list)

  await open(item, { sharedProps: ['errors'] })
  router.replaceProp('items', (items) => items?.toLowerCase())
  router.replaceProp('stats', (stats) => `${stats} changed`)
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')

  // An app can turn off that Inertia tells which props are shared.
  await open(item)
  router.replaceProp('items', (items) => items?.toLowerCase())
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
})

test('a form that names props of the page loads them after that page has arrived', async () => {
  const release = holdBack(list)

  await open(item)
  router.post(item, {}, { only: ['_modal.props.title', 'stats'] })
  await settle()

  assert.deepEqual(requested(), ['/items', '/items/1'])

  // This answer is from before the form was sent.
  await release()
  await release()

  const { headers } = server.requests.at(-1)

  assert.deepEqual(requested(), ['/items', '/items/1', '/items'])
  assert.equal(headers['x-inertia-partial-data'], 'stats')
  assert.equal(headers['x-inertia-partial-component'], 'Items/Index')
  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
})

test('flash data shows once, along with the page behind the modal', async () => {
  const messages = []
  const stopListening = router.on('flash', ({ detail: { flash } }) => messages.push(flash.message))
  const release = holdBack(list)

  await open(item, { flash: { message: 'Saved' } })
  assert.deepEqual(messages, [])

  await release()
  stopListening()

  assert.equal(shows(), '<main><p>items A B</p>Saved</main><dialog>/items/1</dialog>')
  assert.deepEqual(messages, ['Saved'])
  assert.equal(tab.state.page.props._modal.flash, undefined)
})

test('the answer to a form that arrives before the page behind the modal keeps waiting for it', async () => {
  const messages = []
  const stopListening = router.on('flash', ({ detail: { flash } }) => messages.push(flash.message))
  const release = holdBack(list)

  await open(item)
  responses[item] = (request) => modalResponse(request, { flash: { message: 'Sent' } })
  router.post(item)
  await settle()

  assert.equal(shows(), '<dialog>/items/1</dialog>')
  assert.deepEqual(messages, [])

  await release()
  stopListening()

  assert.equal(shows(), '<main><p>items A B</p>Sent</main><dialog>/items/1</dialog>')
  assert.deepEqual(messages, ['Sent'])
  assert.equal(requested().filter((url) => url === '/items').length, 1)
})

test('the answer to a form that arrives after the page behind the modal keeps that page', async () => {
  const releaseList = holdBack(list)
  const releaseItem = holdBack(item)

  await open(item)
  router.post(item)
  await settle()
  await releaseList()
  await releaseItem()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  assert.equal(requested().filter((url) => url === '/items').length, 1)
})

test('validation errors do not lose the props that the modal was already loading', async () => {
  responses[item] = (request) => {
    if (request.method === 'GET') {
      return partialResponse(request, { history: 'history' })
    }

    const response = modalResponse(request)

    response.props.errors = { title: 'Required' }

    return response
  }

  const { [item]: respond } = responses
  const release = holdBack(item)

  await open(item, { deferredProps: { default: ['_modal.props.history'] } })
  responses[item] = respond
  router.post(item)
  await settle()
  await release()

  assert.equal(usePage().props.errors.title, 'Required')
  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1 history</dialog>')
})

test('leaving the modal before the page behind it arrives ignores that page, and going back loads it', async () => {
  const release = holdBack(list)

  await open(item)
  await visit(people)
  await release()

  assert.equal(shows(), '<p>people</p>')
  assert.equal(tab.url, people)

  responses[list] = listPage
  await tab.go(-1)

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)
})

test('the modal can close before the page behind it arrives', async () => {
  const release = holdBack(list)

  await open(item)
  current.leave()
  await settle()
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main>')
  assert.equal(tab.url, list)
  assert.deepEqual(answered(), ['/items'])
})

test('the modal can close before the page that its base URL redirects to arrives', async () => {
  responses[list] = () => page('Items/Index', `${list}?status=open`, { items: 'A B' })
  const release = holdBack(list)

  await open(item)
  current.leave()
  await settle()
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main>')
  assert.equal(tab.url, `${list}?status=open`)
  assert.deepEqual(answered(), ['/items'])
})

test('closing to the modal beneath does not wait for the page behind both', async () => {
  const release = holdBack(list)

  await open(item)
  await visit(`${origin}/items/2`, { headers: { 'X-Inertia-Modal-Return': 'true' } })
  current.leave()
  await settle()
  assert.equal(shows(), '<dialog>/items/1</dialog>')

  await release()
  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
})

test('a page that is on its way is loaded again when it may miss something', async () => {
  const closings = {
    'a form was sent': () => {
      router.put(item, {}, { onSuccess: () => current.leave() })
    },
    'only a part is wanted': () => current.leave({ only: ['items'] }),
    'other data is wanted': () => current.leave({ data: { status: 'open' } }),
  }

  for (const [name, closeModal] of Object.entries(closings)) {
    responses[list] = listPage
    responses[item] = modalResponse
    const release = holdBack(list)

    await open(item)
    server.requests.length = 0
    responses[list] = () => page('Items/Index', list, { items: 'C D' })
    closeModal()
    await settle()
    await release()

    assert.equal(shows(), '<main><p>items C D</p></main>', name)
    assert.equal(requested().filter((url) => url !== '/items/1').length, 1, name)
  }
})

test('another modal can open before the page behind the first one arrives', async () => {
  const release = holdBack(list)

  await open(item)
  await visit(`${origin}/items/2`)

  assert.equal(shows(), '<dialog>/items/2</dialog>')

  await release()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/2</dialog>')

  current.leave()
  await settle()

  assert.equal(shows(), '<main><p>items A B</p></main>')
})

test('reloading props of the page before it is there loads them again after it', async () => {
  const release = holdBack(list)

  await open(item)
  responses[item] = ({ url, headers }) => ({ header: 'x-inertia-modal', ...page(headers['x-inertia-partial-component'], url) })

  // Such as a poll. The page may have been requested before the data changed.
  for (let times = 0; times < 2; times++) {
    router.reload({ only: ['items'] })
    await settle()
  }

  assert.equal(shows(), '<dialog>/items/1</dialog>')

  responses[list] = ({ headers }) => page('Items/Index', list, { items: headers['x-inertia-partial-data'] === 'items' ? 'A B C' : 'A B' })
  await release()

  assert.equal(shows(), '<main><p>items A B C</p></main><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items', '/items/1', '/items/1', '/items'])
})

test('a filter for the page before it is there loads that page with it', async () => {
  const release = holdBack(list)

  await open(item)
  responses[item] = ({ url, headers }) => ({ header: 'x-inertia-modal', ...page(headers['x-inertia-partial-component'], url) })
  responses[list] = ({ url }) => page('Items/Index', url, { items: new URL(url).searchParams.get('filter') ?? 'all' })
  router.reload({ only: ['items'], data: { filter: 'done' } })
  await settle()
  await release()

  assert.equal(shows(), '<main><p>items done</p></main><dialog>/items/1</dialog>')
  assert.equal(tab.url, item)
  assert.deepEqual(requested(), ['/items', '/items/1', '/items?filter=done'])

  // Later reloads keep the filter, and so does closing the modal.
  router.reload({ only: ['items'] })
  await settle()

  assert.equal(requested().at(-1), '/items?filter=done')

  current.leave()
  await settle()

  assert.equal(tab.url, `${list}?filter=done`)
})

test('a filter for the page before it is there also loads props that the page leaves out', async () => {
  const release = holdBack(list)

  await open(item)
  responses[item] = ({ url, headers }) => ({ header: 'x-inertia-modal', ...page(headers['x-inertia-partial-component'], url) })
  responses[list] = ({ url, headers }) => page('Items/Index', url, headers['x-inertia-partial-data'] ? { stats: 'stats' } : { items: 'done' })
  router.reload({ only: ['items', 'stats'], data: { filter: 'done' } })
  await settle()
  await release()

  assert.equal(shows(), '<main><p>items done stats</p></main><dialog>/items/1</dialog>')
  assert.deepEqual(requested(), ['/items', '/items/1', '/items?filter=done', '/items?filter=done'])
  assert.equal(server.requests.at(-1).headers['x-inertia-partial-data'], 'stats')
})

test('the page gets a prop that loads once from the modal, when both have it', async () => {
  const once = (prop) => ({ onceProps: { stats: { prop, expiresAt: null } } })

  // The server leaves out what the browser says it has.
  responses[list] = ({ headers }) => page(
    'Items/Index', list, { items: 'A B', ...(headers['x-inertia-except-once-props'] !== 'stats' && { stats: 'loaded again' }) }, once('stats'),
  )

  await open(item, { props: { stats: '3 open' }, ...once('_modal.props.stats') })

  assert.equal(shows(), '<main><p>items A B 3 open</p></main><dialog>/items/1</dialog>')
})

test('what the modal remembers stays when the page behind it arrives', async () => {
  const release = holdBack(list)

  await open(item)
  draft.value = 'typed early'
  await nextTick()
  await release()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  assert.deepEqual(tab.state.page.rememberedState, { draft: 'typed early' })

  await visit(people)
  await tab.go(-1)

  assert.equal(draft.value, 'typed early')
})

test('only what the modal remembers is gone once it has closed', async () => {
  await open(item)
  draft.value = 'typed'
  // Like the page does.
  router.remember('open', 'filter')
  await settle()

  current.leave()
  await settle()

  assert.deepEqual(tab.state.page.rememberedState, { filter: 'open' })
})

test('the history stays encrypted when only the modal asks for that', async () => {
  const release = holdBack(list)

  await tab.withEncryption(async (isEncrypted) => {
    await open(item, { encryptHistory: true })
    assert.equal(await isEncrypted(), true)

    await release()
    assert.equal(await isEncrypted(), true)
    assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  })
})

test('a page behind the modal that redirects shows the page it leads to', async () => {
  // The browser follows the redirect by itself.
  responses[list] = () => page('People', people)

  await open(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')

  current.leave()
  await settle()

  assert.equal(tab.url, people)
})

test('a page behind the modal that redirects to a fragment shows behind the modal', async () => {
  // Laravel leaves these to the client.
  const redirectTo = (url) => () => ({ headers: { 'x-inertia-redirect': url }, status: 409 })

  responses[list] = redirectTo(`${people}#staff`)

  await open(item)

  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')
  assert.deepEqual(tab.loaded, [])

  current.leave()
  await settle()

  assert.equal(tab.url, `${people}#staff`)

  // A relative URL is relative to the page that redirects.
  responses[`${origin}/admin/list`] = redirectTo('people#staff')
  responses[`${origin}/admin/people`] = () => page('People', `${origin}/admin/people`)
  await open(item, { baseUrl: `${origin}/admin/list` })

  assert.equal(requested().at(-1), '/admin/people')
  assert.equal(shows(), '<p>people</p><dialog>/items/1</dialog>')

  // The browser can't load these behind the modal.
  for (const url of ['https://other.test/#staff', `${list}#again`]) {
    responses[list] = redirectTo(url)
    tab.loaded.length = 0
    await open(item)

    assert.deepEqual(tab.loaded, [list])
  }
})

test('the page behind the modal loads from the origin of the browser', async () => {
  // The server is behind a proxy.
  await open(item, { baseUrl: 'http://internal:8080/items' })

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  assert.deepEqual(server.requests.map(({ url }) => url), [list])
})

test('the modal closes to the fragment of its base URL', async () => {
  await open(item, { baseUrl: `${list}#archive` })

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')

  current.leave()
  await settle()

  assert.equal(tab.url, `${list}#archive`)

  // Also after a part of the page loaded again, with or without a filter.
  for (const [data, url] of [[{}, `${list}#archive`], [{ filter: 'done' }, `${list}?filter=done#archive`]]) {
    responses[list] = (request) => page('Items/Index', request.url, { items: 'A B' })
    await open(item, { baseUrl: `${list}#archive` })
    router.reload({ only: ['items'], data })
    await settle()
    current.leave()
    await settle()

    assert.equal(tab.url, url)
  }
})

test('a page behind the modal that fails, or is not an Inertia page, loads in full', async () => {
  const failures = [
    { ...page('Error', list), status: 403 },
    { headers: { 'content-type': 'text/html' }, status: 404 },
    { headers: { 'content-type': 'text/html' } },
    { headers: { 'x-inertia-location': list }, status: 409 },
  ]

  for (const failure of failures) {
    responses[list] = () => failure
    tab.loaded.length = 0

    await open(item)

    assert.deepEqual(tab.loaded, [list])
    assert.equal(shows(), '<dialog>/items/1</dialog>')
  }

  // The assets of the app changed since the modal was rendered, so load that again too.
  responses[list] = () => ({ headers: { 'x-inertia-location': list, 'x-inertia-version': 'new' }, status: 409 })
  tab.loaded.length = 0
  await open(item)

  assert.deepEqual(tab.loaded, [item])

  // The modal changes while the browser is leaving for a page that failed.
  responses[list] = () => ({ ...page('Error', list), status: 403 })
  tab.loaded.length = 0
  await open(item)
  router.replaceProp('_modal.props.title', 'changed')
  await settle()

  assert.deepEqual(tab.loaded, [list])
  assert.equal(window.sessionStorage.getItem('inertia-modal-open'), 'null')

  responses[list] = () => ({ headers: { 'x-inertia-location': list, 'x-inertia-version': 'new' }, status: 409 })
  tab.loaded.splice(0, Infinity, item)

  // A cache still has the modal with the assets from before, so don't load it again.
  await open(item)

  assert.deepEqual(tab.loaded, [item, list])

  // The user left the modal already.
  const release = holdBack(list)

  tab.loaded.length = 0
  await open(item)
  await visit(people)
  await release()

  assert.deepEqual(tab.loaded, [])
  assert.equal(shows(), '<p>people</p>')
})

/** The answer to a form that leads to a modal with `withBasePage()`, which has no key yet. */
const redirected = () => {
  const { props, ...answer } = directPage(item)

  return { ...answer, props: { ...props, _modal: { ...props._modal, key: undefined } } }
}

test('a redirect can open a modal directly', async () => {
  responses[login] = redirected

  // The first login form is on a page, and the second one in a modal with the same component.
  for (const start of [people, `${origin}/items/2`]) {
    responses[list] = listPage
    await visit(start)

    const release = holdBack(list)

    await visit(login, { method: 'post' })
    assert.equal(shows(), '<dialog>/items/1</dialog>')

    await release()

    assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
    assert.equal(tab.url, item)

    // Another modal opens over the page as usual.
    await visit(`${origin}/items/3`)
    assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/3</dialog>')

    await tab.go(-2)
    assert.equal(tab.url, start)
  }

  const visits = server.requests.map(({ headers }) => headers['x-inertia-modal-visit'])

  assert.ok(visits.every(Boolean))
  assert.equal(new Set(visits).size, visits.length)
})

test('a redirect that opens a modal directly scrolls to the top', async () => {
  responses[login] = redirected
  await visit(people)

  assert.deepEqual(await tab.scrolledTo(() => visit(login, { method: 'post' })), [[0, 0]])
})

test('requests that are not for Inertia stay as they are', async () => {
  await http.getClient().request({ method: 'get', url: 'https://api.test/items' })

  assert.equal('x-inertia-modal-visit' in server.requests.at(-1).headers, false)
})

test('a modal that is the page behind another one is there when that closes', async () => {
  const task = `${origin}/tasks/5`

  responses[item] = (request) => request.headers['x-inertia-modal-direct'] ? directPage(item, { flash: { message: 'Seen' } }) : modalResponse(request)

  await open(task, { baseUrl: item })

  assert.equal(shows(), '<main><p>items A B</p>Seen</main><dialog>/tasks/5</dialog>')
  assert.deepEqual(requested(), ['/items/1', '/items'])
  assert.equal(modalsMounted, 1)

  current.leave()
  await settle()

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')

  current.leave()
  await settle()

  assert.equal(shows(), '<main><p>items A B</p></main>')
  assert.equal(tab.url, list)
})

test('a modal that is the page behind another one gets its own page when that closes before it is there', async () => {
  const task = `${origin}/tasks/5`
  const answer = (request) => request.headers['x-inertia-modal-direct'] ? directPage(item) : modalResponse(request)
  const leaves = [
    () => current.leave(),
    // A link in the modal, and a form that redirects.
    () => router.visit(item),
    () => router.put(task),
  ]

  responses[task] = (request) => modalResponse({ ...request, url: item })

  for (const leave of leaves) {
    responses[item] = answer
    const release = holdBack(item)

    await open(task, { baseUrl: item })
    responses[item] = answer
    leave()
    await settle()
    await release()

    assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
    assert.equal(tab.url, item)

    current.leave()
    await settle()

    assert.equal(shows(), '<main><p>items A B</p></main>')
    assert.equal(tab.url, list)
  }
})

test('modals that have each other as the page behind them stop loading', async () => {
  const errors = []
  const report = console.error

  console.error = (error) => errors.push(error)
  responses[item] = () => directPage(item, { baseUrl: `${origin}/tasks/5` })

  try {
    await open(`${origin}/tasks/5`, { baseUrl: item })
  } finally {
    console.error = report
  }

  assert.equal(shows(), '<dialog>/tasks/5</dialog>')
  assert.deepEqual(requested(), ['/items/1'])
  assert.match(errors[0], /tasks\/5 has no page behind it/)
})

test('the scroll position is restored once the page behind the modal is there', async () => {
  const release = holdBack(list)

  await open(item)
  window.history.replaceState({ ...tab.state, documentScrollPosition: { top: 300, left: 0 } }, '', item)
  await visit(people)
  await tab.go(-1)

  const positions = await tab.scrolledTo(release)

  assert.equal(shows(), '<main><p>items A B</p></main><dialog>/items/1</dialog>')
  assert.deepEqual(positions, [[0, 300]])
})

