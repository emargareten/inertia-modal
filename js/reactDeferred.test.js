import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server } from './testing/browser.js'

// Its own app, which opens a modal directly. Inertia looks for a browser while it loads,
// so it comes after the fake one.
const { createInertiaApp } = await import('@inertiajs/react')
const { createElement: h, lazy, Suspense } = await import('react')
const { setupModal } = await import('./react/index.js')
const { root, until } = await import('./testing/reactRenderer.js')

const firstPage = {
  component: 'Items/Index',
  props: {
    errors: {},
    _modal: { component: 'Items/Show', key: 'first', redirectURL: '/items', props: { title: 'Item 1' } },
  },
  url: '/items/1',
  version: null,
  deferredProps: { default: ['_modal.props.stats'] },
}

server.respond = ({ url, headers }) => ({
  header: 'x-inertia-modal',
  component: 'Items/Index',
  props: { errors: {}, _modal: { component: 'Items/Show', key: headers['x-inertia-modal-key'] ?? 'new', props: { stats: 3 } } },
  url: url.replace(origin, ''),
  version: null,
})

// A layout that React has to wait for, like a lazy one, so the modal renders later.
let loadLayout

const Layout = lazy(() => new Promise((resolve) => {
  loadLayout = () => resolve({ default: ({ children }) => h('main', null, children) })
}))

const Index = () => h('p', null, 'Items')
Index.layout = (page) => h(Layout, null, page)

const Show = ({ title }) => h('dialog', null, title)

const resolve = (name) => name === 'Items/Show' ? Show : Index

test('the deferred props of a modal opened directly tell the server about the modal', async () => {
  await createInertiaApp({
    page: firstPage,
    progress: false,
    resolve,
    setup({ App, props }) {
      root.render(h(Suspense, { fallback: null }, setupModal(h(App, props), { resolve })))
    },
  })

  await until(() => server.requests.length > 0)

  loadLayout?.()

  const { headers } = server.requests[0]

  assert.equal(headers['x-inertia-partial-data'], '_modal.props.stats')
  assert.equal(headers['x-inertia-modal-key'], 'first')
})
