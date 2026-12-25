import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Its own app, with a wrapper around the modals and pages with different layouts.
const { App, createInertiaApp, router, usePage } = await import('@inertiajs/vue3')
const { h, inject, provide } = await import('vue')
const { modal, useModal, usePageUrl } = await import('./vue/index.js')

const list = `${origin}/items`
const login = `${origin}/login`

const Layout = { render() { return h('main', this.$slots.default()) } }

// The providers of the layout, which the app also passes as the wrapper.
let wrappersMounted = 0

const Providers = {
  setup(props, { slots }) {
    wrappersMounted++
    provide('locale', 'nl')

    return () => h('section', { url: usePage().url }, slots.default())
  },
}

let current

const Show = {
  props: ['title'],
  setup(props) {
    current = useModal()

    const values = [inject('locale'), inject('theme')]

    return () => h('dialog', [props.title, ...values].join())
  },
}

const pages = {
  'Items/Index': { layout: Layout, render: () => h('p', 'Items') },
  Login: { render: () => h('p', 'Login') },
}

const page = (component, url) => ({ component, props: { errors: {} }, url: url.replace(origin, ''), version: null })

server.respond = ({ url, headers }) => ({ [list]: page('Items/Index', url), [login]: page('Login', url) })[url.replace(/\?.*/, '')] ?? {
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

const shows = () => screen.innerHTML.replaceAll('<!---->', '')

const visit = async (url) => {
  router.visit(url)
  await settle()
}

const close = async () => {
  current.leave()
  await settle()
}

after(() => router.flushAll())

test('a modal renders after the page, in the wrapper and in what the app has around Inertia', async () => {
  await createInertiaApp({
    page: page('Items/Index', list),
    progress: false,
    resolve: (name) => pages[name] ?? Show,
    setup({ App, props, plugin }) {
      createAppOnScreen({
        setup() {
          provide('theme', 'dark')

          return () => h('div', h(App, props))
        },
      })
        .use(plugin)
        .use(modal, { wrapper: Providers })
        .mount(screen)
    },
  })

  await visit(list)

  assert.equal(shows(), '<div><main><p>Items</p></main></div>')

  await visit(`${origin}/items/1`)

  assert.equal(shows(), '<div><main><p>Items</p></main><section url="/items/1"><dialog>1,nl,dark</dialog></section></div>')
})

test('the wrapper stays when another modal opens, and goes with the last one', async () => {
  const mounted = wrappersMounted

  await visit(`${origin}/items/2`)

  assert.equal(shows(), '<div><main><p>Items</p></main><section url="/items/2"><dialog>2,nl,dark</dialog></section></div>')
  assert.equal(wrappersMounted, mounted)

  await close()

  assert.equal(shows(), '<div><main><p>Items</p></main></div>')
  assert.equal(tab.url, list)
})

test('a modal opens over a page with another layout', async () => {
  await visit(login)
  await visit(`${origin}/items/1`)

  assert.equal(shows(), '<div><p>Login</p><section url="/items/1"><dialog>1,nl,dark</dialog></section></div>')

  await close()

  assert.equal(shows(), '<div><p>Login</p></div>')
})

test('the layout keeps the URL of the page while a modal is open', async () => {
  const pageUrl = usePageUrl()

  await visit(`${list}?filter=done`)
  assert.equal(pageUrl.value, '/items?filter=done')

  await visit(`${origin}/items/1`)
  await visit(`${origin}/items/2`)
  assert.equal(usePage().url, '/items/2')
  assert.equal(pageUrl.value, '/items?filter=done')

  await close()
  assert.equal(usePage().url, '/items?filter=done')
  assert.equal(pageUrl.value, '/items?filter=done')

  await visit(login)
  assert.equal(pageUrl.value, '/login')
})

test('an app without the plugin renders no modals', async () => {
  await visit(`${origin}/items/1`)

  const container = screen.cloneNode()
  const { Login } = pages
  const props = { initialPage: page('Login', login), initialComponent: Login, resolveComponent: () => Login }

  createAppOnScreen({ render: () => h(App, props) }).mount(container)
  await settle()

  assert.equal(container.innerHTML, '<p>Login</p>')

  await close()
})

test('a page or layout gets the attributes of the Inertia app, as without the plugin', async () => {
  const warnings = []
  const report = console.warn
  console.warn = (warning) => warnings.push(warning)

  // Inertia keeps them from other pages and layouts, and marks the components of those.
  const Inheriting = { inheritAttrs: true, props: ['errors'], render: () => h('p', 'Page') }
  const WithLayout = { layout: (h, page) => h({ ...Layout, inheritAttrs: true }, () => page), render: () => h('p', 'Page') }

  try {
    for (const [component, html] of [[Inheriting, '<p id="app">Page</p>'], [WithLayout, '<main id="app"><p>Page</p></main>']]) {
      const container = screen.cloneNode()
      const props = { initialPage: page('Page', list), initialComponent: component, resolveComponent: () => component, id: 'app' }

      createAppOnScreen({ render: () => h(App, props) }).use(modal).mount(container)
      await settle()

      assert.equal(container.innerHTML.replaceAll('<!---->', ''), html)
    }
  } finally {
    console.warn = report
  }

  assert.deepEqual(warnings, [])
})
