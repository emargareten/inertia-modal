import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server, settle } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Its own app, which starts with a full page load by going back, such as from another site.
// Inertia reads how the page was loaded while it loads itself.
window.performance.getEntriesByType = () => [{ type: 'back_forward' }]

const { createInertiaApp } = await import('@inertiajs/vue3')
const { h } = await import('vue')
const { modal } = await import('./vue/index.js')

const pages = {
  'Items/Index': { props: ['items'], render() { return h('p', this.items) } },
  'Items/Show': { render: () => h('dialog', 'item') },
}

const page = (component, modalProps, props = {}) => ({
  component,
  props: { errors: {}, ...props, _modal: { component: 'Items/Show', redirectURL: `${origin}/items`, props: {}, ...modalProps } },
  url: '/items/1',
  version: null,
})

test('coming back to a modal takes the page behind it from the history', async () => {
  const fromHistory = page('Items/Index', { key: 'modal-1', backdropURL: '/items' }, { items: 'A B' })

  window.history.replaceState({ page: fromHistory }, '', '/items/1')

  await createInertiaApp({
    page: page('Items/Show', { key: 'modal-2', direct: true }),
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ App, props, plugin }) => createAppOnScreen({ render: () => h(App, props) }).use(plugin).use(modal).mount(screen),
  })
  await settle()

  assert.equal(screen.innerHTML, '<p>A B</p><dialog>item</dialog>')
  assert.deepEqual(server.requests, [])
})
