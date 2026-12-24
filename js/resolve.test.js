import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { origin, server, settle } from './testing/browser.js'
import { createApp } from './testing/renderer.js'

// Its own app, since the app of the other tests has a resolve option for modals.
const { createInertiaApp, router } = await import('@inertiajs/vue3')
const { h, nextTick } = await import('vue')
const { modal } = await import('./vue/index.js')

const resolved = []
const mounted = []

const themed = (theme) => ({
  'Items/Index': { setup: () => () => null },
  'Items/Show': {
    props: ['title'],
    setup({ title }) {
      mounted.push([theme, title])

      return () => null
    },
  },
})

const themes = { light: themed('light'), dark: themed('dark') }

/** Takes a moment, like `import()` does, also for a file that it loaded before. */
const load = (component) => new Promise((resolve) => setTimeout(() => resolve(component)))

const visit = async (url) => {
  router.visit(url)
  await settle()
  await load()
}

after(() => router.flushAll())

const pageAt = (path, theme) => {
  const title = path.split('/items/')[1]

  return {
    component: 'Items/Index',
    props: {
      errors: {},
      theme,
      ...(title && { _modal: { component: 'Items/Show', baseURL: '/items', props: { title } } }),
    },
    url: path,
    version: null,
  }
}

test('modals load with the resolve callback of the Inertia app, which may choose them by the page', async () => {
  let theme = 'dark'

  server.respond = ({ url }) => ({
    header: url.includes('/items/') ? 'x-inertia-modal' : 'x-inertia',
    ...pageAt(url.replace(origin, ''), theme),
  })

  await createInertiaApp({
    page: pageAt('/items', theme),
    progress: false,
    resolve: (name, page) => {
      resolved.push([name, page.url])

      return load(themes[page.props.theme][name])
    },
    setup({ App, props, plugin }) {
      createApp({ render: () => h(App, props) })
        .use(plugin)
        .use(modal)
        .mount({})
    },
  })

  await visit('/items/2')

  assert.deepEqual(resolved.filter(([name]) => name === 'Items/Show'), [['Items/Show', '/items/2']])

  // A modal that replaces another one is there as soon as its page is.
  let mountedWithPage

  const stopListening = router.on('navigate', () => nextTick(() => {
    mountedWithPage = [...mounted]
  }))

  await visit('/items/3')
  stopListening()

  assert.deepEqual(mountedWithPage, [['dark', '2'], ['dark', '3']])

  theme = 'light'

  await visit('/items')
  await visit('/items/4')

  assert.deepEqual(mounted, [['dark', '2'], ['dark', '3'], ['light', '4']])

  // The modal stays the same one when a part of it loads again.
  const calls = resolved.length

  router.reload({ only: ['_modal.props.title'] })
  await settle()

  assert.equal(mounted.length, 3)
  assert.equal(resolved.slice(calls).filter(([name]) => name === 'Items/Show').length, 0)
})

test('a resolve option has to be a function', () => {
  assert.throws(() => createApp({}).use(modal, { resolve: 'Pages' }), /resolve option/)
})
