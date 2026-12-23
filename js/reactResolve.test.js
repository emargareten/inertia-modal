import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Window } from 'happy-dom'
import { origin, server } from './testing/browser.js'

// Its own app, since the app of the other tests has a resolve option for modals. Inertia
// looks for a browser while it loads, so it comes after the fake one. React renders into a
// document of its own.
const { createInertiaApp, router } = await import('@inertiajs/react')
const { createElement: h } = await import('react')
const { createRoot } = await import('react-dom/client')
const { Modal, setupModal, useModal } = await import('./react/index.js')

const container = new Window().document.createElement('div')
const root = createRoot(container)

const resolved = []

const themed = (theme) => {
  const Index = () => h('p', null, theme)
  Index.layout = (page) => h('main', null, page, h(Modal))

  const Show = ({ title }) => useModal().show ? h('dialog', null, `${title}, ${theme}`) : null

  return { 'Items/Index': Index, 'Items/Show': Show }
}

const themes = { light: themed('light'), dark: themed('dark') }

/** Takes a moment, like `import()` does, also for a file that it loaded before. */
const load = (component) => new Promise((resolve) => setTimeout(() => resolve(component)))

/** Wait until the page and the modal are on the screen, as React and Inertia work in the background. */
const shows = async (html) => {
  const wanted = `<main>${html}</main>`

  for (let tries = 0; container.innerHTML !== wanted; tries++) {
    assert.ok(tries < 200, `Timed out with ${container.innerHTML}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

after(() => {
  root.unmount()
  router.flushAll()
})

test('modals load with the resolve callback of the Inertia app', async () => {
  let requested

  await createInertiaApp({
    page: {
      component: 'Items/Index',
      props: { errors: {}, theme: 'light', modal: { component: 'Items/Show', key: 'first', redirectURL: '/items', props: { title: 'Item 1' } } },
      url: '/items/1',
      version: null,
    },
    progress: false,
    resolve: (name, page) => {
      resolved.push([name, page.url])

      if (name === 'Items/Show') {
        requested ??= performance.now()
      }

      return load(themes[page.props.theme][name])
    },
    setup({ App, props }) {
      setupModal({ page: props.initialPage })
      root.render(h(App, props))
    },
  })

  await shows('<p>light</p><dialog>Item 1, light</dialog>')

  // React waits 300 ms before it shows a component that `lazy()` had to load.
  assert.ok(performance.now() - requested < 250)
  assert.deepEqual(resolved.filter(([name]) => name === 'Items/Show'), [['Items/Show', '/items/1']])
})

test('an app can choose the component of a modal by the page', async () => {
  let theme = 'dark'

  server.respond = ({ url }) => {
    const title = url.split('/items/')[1]

    return {
      header: title ? 'x-inertia-modal' : 'x-inertia',
      component: 'Items/Index',
      props: {
        errors: {},
        theme,
        ...(title && { modal: { component: 'Items/Show', key: title, redirectURL: '/items', props: { title } } }),
      },
      url: url.replace(origin, ''),
      version: null,
    }
  }

  router.visit('/items')
  await shows('<p>dark</p>')

  router.visit('/items/2')
  await shows('<p>dark</p><dialog>2, dark</dialog>')

  // A modal that replaces another one is there as soon as its page is.
  let html

  const stopListening = router.on('navigate', () => {
    html = container.innerHTML
  })

  router.visit('/items/3')
  await shows('<p>dark</p><dialog>3, dark</dialog>')
  stopListening()

  assert.equal(html, '<main><p>dark</p><dialog>3, dark</dialog></main>')

  theme = 'light'

  router.visit('/items')
  await shows('<p>light</p>')

  router.visit('/items/4')
  await shows('<p>light</p><dialog>4, light</dialog>')
})

test('a resolve option has to be a function', () => {
  assert.throws(() => setupModal({ resolve: 'Pages', page: {} }), /resolve option/)
})
