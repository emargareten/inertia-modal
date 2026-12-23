import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Window } from 'happy-dom'
import './testing/browser.js'

// Its own app, since the app of the other tests has a resolve option for modals. Inertia
// looks for a browser while it loads, so it comes after the fake one. React renders into a
// document of its own.
const { createInertiaApp, router } = await import('@inertiajs/react')
const { createElement: h } = await import('react')
const { createRoot } = await import('react-dom/client')
const { Modal, setupModal } = await import('./react/index.js')

const container = new Window().document.createElement('div')
const root = createRoot(container)

after(() => {
  root.unmount()
  router.flushAll()
})

test('modals load with the resolve callback of the Inertia app', async () => {
  const resolved = []

  const Index = () => h('p', null, 'Items')
  Index.layout = (page) => h('main', null, page, h(Modal))

  const components = { 'Items/Index': Index, 'Items/Show': ({ title }) => h('dialog', null, title) }

  await createInertiaApp({
    page: {
      component: 'Items/Index',
      props: { errors: {}, modal: { component: 'Items/Show', key: 'first', redirectURL: '/items', props: { title: 'Item 1' } } },
      url: '/items/1',
      version: null,
    },
    progress: false,
    resolve: (name, page) => {
      resolved.push([name, page?.url])

      return components[name]
    },
    setup({ App, props }) {
      setupModal({ page: props.initialPage })
      root.render(h(App, props))
    },
  })

  for (let tries = 0; !container.querySelector('dialog'); tries++) {
    assert.ok(tries < 200, 'Timed out')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  assert.equal(container.querySelector('dialog').textContent, 'Item 1')
  assert.deepEqual(resolved.filter(([name]) => name === 'Items/Show'), [['Items/Show', '/items/1']])
})

test('a resolve option has to be a function', () => {
  assert.throws(() => setupModal({ resolve: 'Pages', page: {} }), /resolve option/)
})
