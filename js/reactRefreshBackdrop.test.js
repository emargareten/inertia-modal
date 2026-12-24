import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server } from './testing/browser.js'

// Its own app. Inertia looks for a browser while it loads, so it comes after the fake one.
const { App, createInertiaApp, router } = await import('@inertiajs/react')
const { createElement: h, useEffect, useState } = await import('react')
const { setupModal, useModal } = await import('./react/index.js')
const { root, shows, until } = await import('./testing/reactRenderer.js')

const list = `${origin}/items`
const people = `${origin}/people`

let modalsMounted = 0
let current
let type

const Items = ({ items }) => {
  const [typed, setTyped] = useState('')

  type = setTyped

  return h('p', null, ['items', items, typed].filter(Boolean).join(' '))
}

const Show = ({ title }) => {
  current = useModal()

  useEffect(() => {
    modalsMounted++
  }, [])

  return h('dialog', null, title)
}

const pages = { Error: () => h('p', null, 'failed'), Items, Show, People: () => h('p', null, 'people') }

const page = (component, url, props = {}) => ({
  component, props: { errors: {}, ...props }, url: url.replace(origin, ''), version: null,
})

let version = 0
let fails = false

server.respond = ({ url, headers }) => ({
  [list]: () => fails ? { ...page('Error', url), status: 403 } : page('Items', url, { items: `v${++version}` }),
  [people]: () => page('People', url),
})[url]?.() ?? {
  header: 'x-inertia-modal',
  ...page('Show', url, {
    _modal: {
      component: 'Show',
      key: `modal-${server.requests.length}`,
      refreshBackdrop: true,
      props: { title: url.replace(origin, '') },
      ...(url.endsWith('/forced') ? { redirectURL: list, forceBase: true } : { redirectURL: headers['x-inertia-modal-redirect'] }),
    },
  }),
}

test('the page behind a modal loads again, or makes way for the page of the base URL', async () => {
  await createInertiaApp({
    page: page('Items', list, { items: 'v0' }),
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ props }) => root.render(setupModal(h(App, props))),
  })
  await shows('<p>items v0</p>')
  type('typed')

  router.visit(`${origin}/items/1`)
  await shows('<p>items v1 typed</p><dialog>/items/1</dialog>', `${origin}/items/1`)
  assert.equal(modalsMounted, 1)

  current.redirect()
  await shows('<p>items v2 typed</p>', list)

  router.visit(people)
  await shows('<p>people</p>', people)

  router.visit(`${origin}/forced`)
  await shows('<p>items v3</p><dialog>/forced</dialog>', `${origin}/forced`)
  assert.equal(modalsMounted, 2)

  current.redirect()
  await shows('<p>items v4</p>', list)
})

test('an error page of the app does not replace the modal and the page', async () => {
  const failures = []

  router.on('httpException', ({ detail: { response } }) => failures.push(response.status))
  fails = true
  server.requests.length = 0

  router.visit(`${origin}/items/2`)
  await until(() => failures.length > 0)
  // A change of the modal does not ask for the page again.
  router.replaceProp('_modal.props.title', 'changed')
  await shows('<p>items v4</p><dialog>changed</dialog>', `${origin}/items/2`)

  assert.deepEqual(failures, [403])
  assert.equal(server.requests.length, 2)
})
