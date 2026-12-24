import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { origin, server, settle } from './testing/browser.js'
import { createApp } from './testing/renderer.js'

// Its own app, since the app of the other tests is already mounted.
const { createInertiaApp, router, usePage } = await import('@inertiajs/vue3')
const { h } = await import('vue')
const { modal } = await import('./vue/index.js')

const component = { setup: () => () => null }

// Inertia keeps a prefetched page for 30 seconds, with a timer that keeps the tests running.
after(() => router.flushAll())

test('a modal that was prefetched before the app mounts closes to the page', async () => {
  server.respond = ({ url }) => ({
    header: 'x-inertia-modal',
    component: 'Items/Show',
    props: { errors: {}, _modal: { component: 'Items/Show', key: 'first', baseURL: `${origin}/base`, props: {} } },
    url: url.replace(origin, ''),
    version: null,
  })

  await createInertiaApp({
    page: { component: 'Items/Index', props: { errors: {} }, url: '/items', version: null },
    progress: false,
    resolve: () => component,
    setup({ App, props, plugin }) {
      const app = createApp({ render: () => h(App, props) })
        .use(plugin)
        .use(modal, { resolve: () => component })

      router.prefetch(`${origin}/items/1`)
      app.mount({})
    },
  })

  // Inertia sends a prefetch once the app has a page, which it checks every 50 ms.
  while (server.requests.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }

  await settle()
  router.visit(`${origin}/items/1`)
  await settle()

  assert.equal(server.requests.length, 1)
  assert.deepEqual(usePage().props._modal.closeURLs, [`${origin}/items`])
})
