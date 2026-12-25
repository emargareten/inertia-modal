import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server } from './testing/browser.js'

// Its own app, with strict mode, a wrapper around the modals and pages with different layouts.
// Inertia looks for a browser while it loads, so it comes after the fake one.
const { App, createInertiaApp, router, usePage } = await import('@inertiajs/react')
const { createContext, createElement: h, StrictMode, useContext, useEffect } = await import('react')
const { openModal, setupModal, useModal, usePageUrl } = await import('./react/index.js')
const { root, shows } = await import('./testing/reactRenderer.js')

const list = `${origin}/items`
const login = `${origin}/login`
const broken = `${origin}/broken`

const Locale = createContext('none')
const Theme = createContext('none')

let layoutURL

const Layout = ({ children }) => {
  layoutURL = usePageUrl()

  return h('main', null, children)
}

// The providers of the layout, which the app also passes as the wrapper.
let wrappersRemoved = 0

const Providers = ({ children }) => {
  const { url } = usePage()

  useEffect(() => () => {
    wrappersRemoved++
  }, [])

  if (url === '/broken') {
    throw new Error('Failed to render the wrapper')
  }

  return h(Locale, { value: 'nl' }, h('section', { title: url }, children))
}

let current

const Show = ({ title }) => {
  current = useModal()

  return h('dialog', null, [title, useContext(Locale), useContext(Theme)].join())
}

const Index = () => h('p', null, 'Items')
Index.layout = (page) => h(Layout, null, page)

const pages = { 'Items/Index': Index, Login: () => h('p', null, 'Login') }

const page = (component, url) => ({ component, props: { errors: {} }, url: url.replace(origin, ''), version: null })

server.respond = ({ url, headers }) => ({ [list]: page('Items/Index', url), [login]: page('Login', url) })[url] ?? {
  header: 'x-inertia-modal',
  component: 'Items/Show',
  props: {
    errors: {},
    _modal: {
      component: 'Items/Show',
      baseUrl: `${origin}/base`,
      props: { title: url.split('/').at(-1) },
    },
  },
  url: url.replace(origin, ''),
  version: null,
}

test('a modal renders after the page, in the wrapper and in what the app has around Inertia', async () => {
  await createInertiaApp({
    page: page('Items/Index', list),
    progress: false,
    resolve: (name) => pages[name] ?? Show,
    setup({ App, props }) {
      // Like the `strictMode` option of Inertia does before `withApp`.
      const app = h(StrictMode, null, h(App, props))

      root.render(h(Theme, { value: 'dark' }, h('div', null, setupModal(app, { wrapper: Providers }))))
    },
  })

  await shows('<div><main><p>Items</p></main></div>')
  router.visit(list)
  await shows('<div><main><p>Items</p></main></div>', list)

  router.visit(`${origin}/items/1`)
  await shows('<div><main><p>Items</p></main><section title="/items/1"><dialog>1,nl,dark</dialog></section></div>')
})

test('the wrapper stays when another modal opens, and goes with the last one', async () => {
  const removed = wrappersRemoved

  router.visit(`${origin}/items/2`)
  await shows('<div><main><p>Items</p></main><section title="/items/2"><dialog>2,nl,dark</dialog></section></div>')

  assert.equal(wrappersRemoved, removed)
  assert.equal(layoutURL, '/items')

  current.leave()
  await shows('<div><main><p>Items</p></main></div>', list)
})

test('a modal opens without a request', async () => {
  const requested = server.requests.length

  openModal('/items/create', 'Items/Create', { props: { title: 'new' } })
  await shows('<div><main><p>Items</p></main><section title="/items/create"><dialog>new,nl,dark</dialog></section></div>', `${origin}/items/create`)
  assert.equal(layoutURL, '/items')
  assert.equal(server.requests.length, requested)

  current.leave()
  await shows('<div><main><p>Items</p></main></div>', list)
})

test('a modal opens over a page with another layout', async () => {
  router.visit(login)
  await shows('<div><p>Login</p></div>', login)

  router.visit(`${origin}/items/1`)
  await shows('<div><p>Login</p><section title="/items/1"><dialog>1,nl,dark</dialog></section></div>')

  current.leave()
  await shows('<div><p>Login</p></div>', login)
})

test('a wrapper that crashes leaves the page', async () => {
  const errors = []
  const report = console.error
  console.error = (error) => errors.push(error)

  try {
    router.visit(broken)
    await shows('<div><p>Login</p></div>', broken)

    assert.ok(errors.length > 0)

    router.visit(`${origin}/items/1`)
    await shows('<div><p>Login</p><section title="/items/1"><dialog>1,nl,dark</dialog></section></div>')
  } finally {
    console.error = report
  }
})

test('an app that renders the page itself keeps doing so', () => {
  const app = h(App, { initialPage: page('Login', login) }, ({ Component }) => h('article', null, h(Component)))
  const [rendered] = setupModal(app).props.children({ Component: pages.Login }).props.children

  assert.equal(rendered.type, 'article')
})

test('setupModal() takes the element of the Inertia app itself', () => {
  const app = h(App, { initialPage: page('Login', login) })

  for (const other of [undefined, { page: {} }, h('div', null, app)]) {
    assert.throws(() => setupModal(other), /requires the element of Inertia's App/)
  }
})
