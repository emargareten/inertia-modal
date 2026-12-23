import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { settle } from './testing/browser.js'
import { createApp } from './testing/renderer.js'

// Its own app, since the app of the other tests has a resolve option for modals.
const { createInertiaApp, router } = await import('@inertiajs/vue3')
const { h } = await import('vue')
const { Modal, modal } = await import('./vue/index.js')

after(() => router.flushAll())

test('modals load with the resolve callback of the Inertia app', async () => {
  const resolved = []
  const titles = []

  const components = {
    'Items/Index': { setup: () => () => null },
    'Items/Show': {
      props: ['title'],
      setup({ title }) {
        titles.push(title)

        return () => null
      },
    },
  }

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
    setup({ App, props, plugin }) {
      createApp({ render: () => [h(App, props), h(Modal)] })
        .use(plugin)
        .use(modal)
        .mount({})
    },
  })

  await settle()

  assert.deepEqual(titles, ['Item 1'])
  assert.deepEqual(resolved.filter(([name]) => name === 'Items/Show'), [['Items/Show', '/items/1']])
})

test('a resolve option has to be a function', () => {
  assert.throws(() => createApp({}).use(modal, { resolve: 'Pages' }), /resolve option/)
})
