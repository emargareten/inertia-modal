import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Window } from 'happy-dom'
import { origin, server, tab } from './testing/browser.js'

// Its own app, with strict mode, a wrapper around the modals and pages with different layouts.
// Inertia looks for a browser while it loads, so it comes after the fake one. React renders
// into a document of its own.
const { App, createInertiaApp, router, usePage } = await import('@inertiajs/react')
const { createContext, createElement: h, StrictMode, useContext, useEffect } = await import('react')
const { createRoot } = await import('react-dom/client')
const { setupModal, useModal } = await import('./react/index.js')

const list = `${origin}/items`
const login = `${origin}/login`
const broken = `${origin}/broken`

const Locale = createContext('none')
const Theme = createContext('none')

const Layout = ({ children }) => h('main', null, children)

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
    modal: {
      component: 'Items/Show',
      key: url,
      redirectURL: headers['x-inertia-modal-redirect'],
      props: { title: url.split('/').at(-1) },
    },
  },
  url: url.replace(origin, ''),
  version: null,
}

const container = new Window().document.createElement('div')
const root = createRoot(container)

/** Wait until the page and the modal are on the screen, as React and Inertia work in the background. */
const shows = async (html, url) => {
  for (let tries = 0; container.innerHTML !== html || (url && tab.url !== url); tries++) {
    assert.ok(tries < 200, `Timed out with ${container.innerHTML}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

after(() => {
  root.unmount()
  router.flushAll()
})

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

  current.redirect()
  await shows('<div><main><p>Items</p></main></div>', list)
})

test('a modal opens over a page with another layout', async () => {
  router.visit(login)
  await shows('<div><p>Login</p></div>', login)

  router.visit(`${origin}/items/1`)
  await shows('<div><p>Login</p><section title="/items/1"><dialog>1,nl,dark</dialog></section></div>')

  current.redirect()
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
