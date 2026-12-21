import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Window } from 'happy-dom'
import { origin, server } from './testing/browser.js'

// Its own app, which opens a modal directly. Inertia looks for a browser while it loads,
// so it comes after the fake one. React renders into a document of its own.
const { createInertiaApp, router } = await import('@inertiajs/react')
const { createElement: h, lazy, Suspense } = await import('react')
const { createRoot } = await import('react-dom/client')
const { Modal, setupModal } = await import('./react/index.js')

const firstPage = {
  component: 'Items/Index',
  props: {
    errors: {},
    modal: { component: 'Items/Show', key: 'first', redirectURL: '/items', props: { title: 'Item 1' } },
  },
  url: '/items/1',
  version: null,
  deferredProps: { default: ['modal.props.stats'] },
}

server.respond = ({ url, headers }) => ({
  header: 'x-inertia-modal',
  component: 'Items/Index',
  props: { errors: {}, modal: { component: 'Items/Show', key: headers['x-inertia-modal-key'] ?? 'new', props: { stats: 3 } } },
  url: url.replace(origin, ''),
  version: null,
})

// A layout that React has to wait for, like a lazy one, so `<Modal>` renders later.
let loadLayout

const Layout = lazy(() => new Promise((resolve) => {
  loadLayout = () => resolve({ default: ({ children }) => h('main', null, children, h(Modal)) })
}))

const Index = () => h('p', null, 'Items')
Index.layout = (page) => h(Layout, null, page)

const Show = ({ title }) => h('dialog', null, title)

const resolve = (name) => name === 'Items/Show' ? Show : Index

const root = createRoot(new Window().document.createElement('div'))

after(() => {
  root.unmount()
  router.flushAll()
})

test('the deferred props of a modal opened directly tell the server about the modal', async () => {
  await createInertiaApp({
    page: firstPage,
    progress: false,
    resolve,
    setup({ App, props }) {
      setupModal({ resolve, page: props.initialPage })
      root.render(h(Suspense, { fallback: null }, h(App, props)))
    },
  })

  for (let tries = 0; server.requests.length === 0; tries++) {
    assert.ok(tries < 200, 'Timed out')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  loadLayout?.()

  const { headers } = server.requests[0]

  assert.equal(headers['x-inertia-partial-data'], 'modal.props.stats')
  assert.equal(headers['x-inertia-modal-key'], 'first')
})
