import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server } from './testing/browser.js'

// Its own app, since the app of the other tests has a resolve option for modals. Inertia
// looks for a browser while it loads, so it comes after the fake one.
const { App, createInertiaApp, router } = await import('@inertiajs/react')
const { createElement: h } = await import('react')
const { setupModal, useModal } = await import('./react/index.js')
const { container, root, shows } = await import('./testing/reactRenderer.js')

const resolved = []

const themed = (theme) => {
  const Index = () => h('p', null, theme)
  const Show = ({ title }) => useModal().show ? h('dialog', null, `${title}, ${theme}`) : null

  return { 'Items/Index': Index, 'Items/Show': Show }
}

const themes = { light: themed('light'), dark: themed('dark') }

/** Takes a moment, like `import()` does, also for a file that it loaded before. */
const load = (component) => new Promise((resolve) => setTimeout(() => resolve(component)))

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
  let requested

  server.respond = ({ url }) => ({
    header: url.includes('/items/') ? 'x-inertia-modal' : 'x-inertia',
    ...pageAt(url.replace(origin, ''), theme),
  })

  await createInertiaApp({
    page: pageAt('/items', theme),
    progress: false,
    resolve: (name, page) => {
      resolved.push([name, page.url])

      if (name === 'Items/Show') {
        requested ??= performance.now()
      }

      return load(themes[page.props.theme][name])
    },
    setup({ App, props }) {
      root.render(setupModal(h(App, props)))
    },
  })

  await shows('<p>dark</p>')

  router.visit('/items/2')
  await shows('<p>dark</p><dialog>2, dark</dialog>')

  // React waits 300 ms before it shows a component that `lazy()` had to load.
  assert.ok(performance.now() - requested < 250)
  assert.deepEqual(resolved.filter(([name]) => name === 'Items/Show'), [['Items/Show', '/items/2']])

  // A modal that replaces another one is there as soon as its page is.
  let html

  const stopListening = router.on('navigate', () => {
    html = container.innerHTML
  })

  router.visit('/items/3')
  await shows('<p>dark</p><dialog>3, dark</dialog>')
  stopListening()

  assert.equal(html, '<p>dark</p><dialog>3, dark</dialog>')

  theme = 'light'

  router.visit('/items')
  await shows('<p>light</p>')

  router.visit('/items/4')
  await shows('<p>light</p><dialog>4, light</dialog>')
})

test('a resolve option has to be a function', () => {
  assert.throws(() => setupModal(h(App, { initialPage: {} }), { resolve: 'Pages' }), /resolve option/)
})
