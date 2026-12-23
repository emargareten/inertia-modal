import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Window } from 'happy-dom'
import { origin, server, tab } from './testing/browser.js'

// Runs the React adapter inside a real Inertia app. Inertia looks for a browser while it
// loads, so it comes after the fake one. React renders into a document of its own.
const { createInertiaApp, Deferred, router, usePage } = await import('@inertiajs/react')
const { Activity, createElement: h, memo, Suspense, use, useEffect, useState, useSyncExternalStore } = await import('react')
const { createRoot } = await import('react-dom/client')
const { Modal, modalData, setupModal, useModal } = await import('./react/index.js')

const list = `${origin}/items`
const item = `${origin}/items/1`
const other = `${origin}/items/2`
const login = `${origin}/login`
const broken = `${origin}/broken/1`
const crashing = `${origin}/crashing/1`
const note = `${origin}/notes/9`
const settings = `${origin}/settings/1`
const stats = `${origin}/stats/1`

const relative = (url) => url.replace(origin, '')

const listPage = (url = list) => ({ component: 'Items/Index', props: { errors: {} }, url: relative(url), version: null })
// After a failed login attempt, the page comes back with validation errors at the same URL.
let loginAttempts = 0

const loginPage = () => ({
  component: 'Login',
  props: loginAttempts ? { errors: { email: 'Wrong' }, attempts: loginAttempts } : { errors: {} },
  url: relative(login),
  version: null,
})

/**
 * Answers like `Emargareten\InertiaModal\Modal`: echoes the close URLs of the client.
 */
const modalPage = ({ url, headers }) => {
  const redirectStack = JSON.parse(headers['x-inertia-modal-redirect-stack'] ?? '[]')
  const [, type, id] = relative(url).split('/')
  const component = { broken: 'Broken', crashing: 'Crashing', notes: 'Notes/Show' }[type] ?? 'Items/Show'

  return {
    header: 'x-inertia-modal',
    component,
    props: {
      errors: {},
      modal: {
        component,
        key: `key-${server.requests.length}`,
        redirectURL: headers['x-inertia-modal-redirect'] ?? tab.url,
        ...(redirectStack.length > 0 ? { redirectStack } : {}),
        props: type === 'notes' ? { body: `Note ${id}` } : { title: `Item ${id}` },
      },
    },
    url: relative(url),
    version: null,
  }
}

/**
 * A modal with a prop named `key`, which a partial reload changes.
 */
const settingsPage = ({ url, headers }) => ({
  header: 'x-inertia-modal',
  component: 'Settings',
  props: {
    errors: {},
    modal: {
      component: 'Settings',
      key: headers['x-inertia-modal-key'] ?? `key-${server.requests.length}`,
      redirectURL: headers['x-inertia-modal-redirect'] ?? tab.url,
      props: { key: headers['x-inertia-partial-data'] ? 'second' : 'first' },
    },
  },
  url: relative(url),
  version: null,
})

/**
 * A modal with a deferred prop.
 */
const statsPage = ({ url, headers }) => {
  const loadsStats = headers['x-inertia-partial-data'] === 'modal.props.stats'

  return {
    header: 'x-inertia-modal',
    component: 'Stats',
    props: {
      errors: {},
      modal: {
        component: 'Stats',
        key: headers['x-inertia-modal-key'] ?? `key-${server.requests.length}`,
        redirectURL: headers['x-inertia-modal-redirect'] ?? tab.url,
        props: loadsStats ? { stats: { open: 3 } } : {},
      },
    },
    url: relative(url),
    version: null,
    ...(loadsStats ? {} : { deferredProps: { default: ['modal.props.stats'] } }),
  }
}

server.respond = (request) => ({ [list]: listPage, [login]: loginPage })[request.url]?.()
  ?? ({ [settings]: settingsPage, [stats]: statsPage }[request.url] ?? modalPage)(request)

let modal

// The instances of the modal components that React showed. One that React shows again as a
// new instance lost its state. A count of effects can't tell, since Activity runs them again
// when it shows the layout, and a count of renders can't either, since React may discard one.
const shown = { Show: new Set(), Settings: new Set(), Stats: new Set() }
let instances = 0

const useInstance = (name) => {
  const [instance] = useState(() => ++instances)

  useEffect(() => {
    shown[name].add(instance)
  }, [instance])
}

const Show = ({ title }) => {
  modal = useModal()

  useInstance('Show')

  // Reads its props from the page as well, which only has them while it shows this modal.
  const fromPage = usePage().props.modal?.props.title.trim()

  return h('dialog', { 'data-show': String(modal.show) }, fromPage ?? title)
}

const Note = ({ body }) => {
  modal = useModal()

  return h('dialog', null, body)
}

// React keeps the prop named `key` to itself, so this reads it from the page.
const Settings = () => {
  modal = useModal()

  useInstance('Settings')

  return h('dialog', null, `Settings ${usePage().props.modal?.props.key}`)
}

const Stats = ({ stats }) => {
  modal = useModal()

  useInstance('Stats')

  return h('dialog', null, h(Deferred, { data: modalData('stats'), fallback: 'Counting' }, () => `${stats.open} open`))
}

// Lets a test make the layout wait, so that Suspense hides it for a moment.
let waitFor = null
const waiting = new Set()

const waitUntil = (promise) => {
  waitFor = promise
  waiting.forEach((listener) => listener())
}

const Waiting = () => {
  useSyncExternalStore((listener) => {
    waiting.add(listener)

    return () => waiting.delete(listener)
  }, () => waitFor)

  if (waitFor) {
    use(waitFor)
  }

  return null
}

// Lets a test hide the layout with Activity, which keeps its state.
let layoutHidden = false
const visibility = new Set()

const hideLayout = (hidden) => {
  layoutHidden = hidden
  visibility.forEach((listener) => listener())
}

// Persistent, like the layout that renders `<Modal>` in an app.
const Layout = ({ children }) => {
  const hidden = useSyncExternalStore((listener) => {
    visibility.add(listener)

    return () => visibility.delete(listener)
  }, () => layoutHidden)

  return h(Activity, { mode: hidden ? 'hidden' : 'visible' }, h('main', null, children, h(Modal), h(Waiting)))
}
const Index = ({ items }) => h('p', null, items ? items.data.join() : 'Items')
Index.layout = (page) => h(Layout, null, page)

// Without `<Modal>`, like a login page with a layout of its own.
// Doesn't render again with the page, only when what it uses changes.
const ModalTitle = memo(() => h('span', { 'data-title': useModal().props?.title ?? 'none' }))

const Login = ({ attempts }) => {
  const { show, props } = useModal()

  return h('form', { 'data-modal': `${show}:${props ? 'props' : 'none'}` }, attempts ? `Login (${attempts})` : 'Login', h(ModalTitle))
}

// The component of a modal that fails to load, such as a chunk that a deploy removed.
let brokenLoads = 0

// The component of a modal that is a new one every time it loads. Only the first one crashes.
let crashingLoads = 0

const loadCrashing = () => {
  const crashes = crashingLoads++ === 0

  return ({ title }) => {
    if (crashes) {
      throw new Error('Failed to render the component')
    }

    return useModal().show ? h('dialog', null, title) : null
  }
}

const resolve = (name) => {
  if (name === 'Crashing') {
    return loadCrashing()
  }

  if (name === 'Broken') {
    brokenLoads++

    return Promise.reject(new Error('Failed to load the component'))
  }

  return { 'Items/Show': Show, 'Notes/Show': Note, Settings, Stats, Login }[name] ?? Index
}

const container = new Window().document.createElement('div')
const root = createRoot(container)

await createInertiaApp({
  page: loginPage(),
  progress: false,
  resolve,
  setup({ App, props }) {
    setupModal({ resolve, page: props.initialPage })
    root.render(h(Suspense, { fallback: null }, h(App, props)))
  },
})

/** Wait until the condition holds, as React and Inertia work in the background. */
const until = async (condition) => {
  for (let tries = 0; !condition(); tries++) {
    assert.ok(tries < 200, 'Timed out')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const dialog = () => container.querySelector('dialog')

after(() => {
  root.unmount()
  router.flushAll()
})

test('a modal URL opened from a page without <Modal> keeps that page', async () => {
  await until(() => container.textContent === 'Login')

  router.visit(item)
  await until(() => tab.url === item)

  assert.equal(container.textContent, 'Login')
})

test('a modal opens over the page with its props', async () => {
  router.visit(list)
  await until(() => container.textContent === 'Items')

  router.visit(item)
  await until(() => dialog()?.getAttribute('data-show') === 'true')

  assert.equal(dialog().textContent, 'Item 1')
  assert.equal(container.querySelector('p').textContent, 'Items')
  assert.equal(tab.url, item)
})

test('a visit from the modal tells the server about it', async () => {
  // The server keys a modal by the request that opened it.
  const key = `key-${server.requests.length - 1}`

  router.visit(other, { headers: { 'X-Inertia-Modal-Return': 'true' } })
  await until(() => dialog()?.textContent === 'Item 2')

  const { headers } = server.requests.at(-1)

  assert.equal(headers['x-inertia-modal-key'], key)
  assert.equal(headers['x-inertia-modal-url'], item)
})

test('close() hides the modal and keeps it rendered', async () => {
  modal.close()
  await until(() => dialog()?.getAttribute('data-show') === 'false')

  assert.equal(dialog().textContent, 'Item 2')
  assert.equal(tab.url, other)
})

test('closing returns to the modal beneath, then to the page', async () => {
  modal.redirect()
  await until(() => dialog()?.textContent === 'Item 1' && tab.url === item)

  assert.equal(server.requests.at(-1).headers['x-inertia-modal-close'], 'true')

  modal.redirect()
  await until(() => dialog() === null && tab.url === list)

  assert.equal(container.querySelector('p').textContent, 'Items')
})

test('a modal that replaces another one never renders the previous one with its props', async () => {
  const errors = []
  const report = console.error
  console.error = (error) => errors.push(error)

  try {
    router.visit(item)
    await until(() => dialog()?.textContent === 'Item 1')

    router.visit(note)
    await until(() => dialog()?.textContent === 'Note 9')

    assert.deepEqual(errors, [])

    modal.redirect()
    await until(() => dialog() === null && tab.url === list)
  } finally {
    console.error = report
  }
})

test('a modal opened from a page without <Modal> keeps that page, after a page with it', async () => {
  router.visit(login)
  await until(() => container.textContent === 'Login')

  router.visit(other)
  await until(() => tab.url === other)

  assert.equal(container.textContent, 'Login')
})

test('a modal whose component fails to load leaves the page, and loads again the next time', async () => {
  const errors = []
  const report = console.error
  console.error = (error) => errors.push(error)

  try {
    router.visit(list)
    await until(() => container.textContent === 'Items')

    router.visit(broken)
    await until(() => errors.length > 0)

    assert.equal(container.textContent, 'Items')

    const loads = brokenLoads

    router.visit(list)
    await until(() => tab.url === list)
    router.visit(broken)
    await until(() => brokenLoads > loads && errors.length > 1)

    assert.equal(container.textContent, 'Items')
  } finally {
    console.error = report
  }
})

test('a modal whose component failed loads again when the history brings it back', async () => {
  const errors = []
  const report = console.error
  console.error = (error) => errors.push(error)

  try {
    router.visit(list)
    await until(() => tab.url === list)

    router.visit(broken)
    await until(() => errors.length > 0)

    const loads = brokenLoads

    await tab.go(-1)
    await until(() => tab.url === list)

    await tab.go(1)
    await until(() => brokenLoads > loads)

    assert.equal(container.textContent, 'Items')
  } finally {
    console.error = report
  }
})

test('a modal that crashed loads again when the history brings it back', async () => {
  const errors = []
  const report = console.error
  console.error = (error) => errors.push(error)

  try {
    router.visit(list)
    await until(() => tab.url === list)

    router.visit(crashing)
    await until(() => errors.length > 0)

    assert.equal(container.textContent, 'Items')

    await tab.go(-1)
    await until(() => tab.url === list)

    await tab.go(1)
    await until(() => dialog()?.textContent === 'Item 1')

    assert.equal(crashingLoads, 2)
  } finally {
    console.error = report
  }
})

test('a page without <Modal> that comes back with validation errors keeps its props behind a modal', async (context) => {
  router.visit(login)
  await until(() => container.textContent === 'Login')

  let reported = false
  const stopListening = router.on('error', ({ detail }) => {
    reported = Boolean(detail.page)
  })

  loginAttempts = 2
  router.reload()
  await until(() => container.textContent === 'Login (2)')
  stopListening()

  if (!reported) {
    loginAttempts = 0

    return context.skip('Inertia reports the page of a response with validation errors from version 3.5')
  }

  router.visit(item)
  await until(() => tab.url === item)

  loginAttempts = 0

  assert.equal(container.textContent, 'Login (2)')
})

test('a modal left for a page without <Modal> does not mount again with the next <Modal>', async () => {
  router.visit(list)
  await until(() => container.textContent === 'Items')

  router.visit(item)
  await until(() => dialog()?.textContent === 'Item 1')

  const instancesShown = shown.Show.size

  router.visit(login)
  await until(() => container.textContent === 'Login')

  router.visit(list)
  await until(() => tab.url === list && container.querySelector('p') !== null)

  assert.equal(dialog()?.textContent, undefined)
  assert.equal(shown.Show.size, instancesShown)
})

test('a modal prop named key that changes keeps the modal mounted', async () => {
  router.visit(settings)
  await until(() => dialog()?.textContent === 'Settings first')

  router.reload({ only: [modalData('key')] })
  await until(() => dialog()?.textContent === 'Settings second')

  assert.equal(shown.Settings.size, 1)

  modal.redirect()
  await until(() => dialog() === null && tab.url === list)
})

test('a deferred prop of a modal arrives together with the page', async () => {
  router.visit(stats)
  await until(() => dialog()?.textContent === '3 open')

  // The same instance, so it didn't fail and load again in between.
  assert.equal(shown.Stats.size, 1)

  modal.redirect()
  await until(() => tab.url === list && !dialog())
})

test('closing a modal while the page of the next one loads closes the modal on the screen', async () => {
  router.visit(item)
  await until(() => dialog()?.textContent === 'Item 1')

  // Inertia loads the component of the page after `beforeUpdate`.
  const stopListening = router.on('beforeUpdate', () => {
    stopListening()
    queueMicrotask(() => modal.redirect())
  })

  router.visit(other, { headers: { 'X-Inertia-Modal-Return': 'true' } })
  await until(() => server.requests.at(-1).headers['x-inertia-modal-close'] === 'true')

  assert.equal(server.requests.at(-1).url, list)

  await until(() => tab.url === list && dialog()?.getAttribute('data-show') !== 'true')

  // In older Inertia versions, the next modal still shows up after the closing visit started,
  // and hides once that lands. Its leave transition would then remove it.
  if (dialog()) {
    modal.redirect()
    await until(() => dialog() === null)
  }
})

test('a modal keeps its state while Suspense hides the layout for a moment', async () => {
  router.visit(item)
  await until(() => dialog()?.getAttribute('data-show') === 'true')

  const instancesShown = shown.Show.size
  let resume

  waitUntil(new Promise((resolve) => {
    resume = resolve
  }))
  await until(() => container.querySelector('main').style.display === 'none')

  resume()
  await until(() => container.querySelector('main').style.display !== 'none')
  waitUntil(null)

  assert.equal(dialog()?.textContent, 'Item 1')
  assert.equal(shown.Show.size, instancesShown)

  modal.redirect()
  await until(() => dialog() === null && tab.url === list)
})

test('a modal keeps its state while Activity hides the layout', async () => {
  router.visit(item)
  await until(() => dialog()?.getAttribute('data-show') === 'true')

  const instancesShown = shown.Show.size

  hideLayout(true)
  await until(() => container.querySelector('main').style.display === 'none')

  hideLayout(false)
  await until(() => container.querySelector('main').style.display !== 'none')

  assert.equal(dialog()?.textContent, 'Item 1')
  assert.equal(shown.Show.size, instancesShown)

  modal.redirect()
  await until(() => dialog() === null && tab.url === list)
})

test('useModal() on a page without <Modal> shows no modal after leaving one', async () => {
  router.visit(item)
  await until(() => dialog()?.getAttribute('data-show') === 'true')

  router.visit(login)
  await until(() => container.textContent === 'Login')

  assert.equal(container.querySelector('form').getAttribute('data-modal'), 'false:none')
})

test('useModal() follows the props of every page, also on a page without <Modal>', async () => {
  const title = () => container.querySelector('span').getAttribute('data-title')

  await until(() => container.textContent === 'Login')

  router.visit(other)
  await until(() => tab.url === other)

  assert.equal(title(), 'Item 2')
})

test('a list keeps all its pages when a modal over it closes', async () => {
  const respond = server.respond
  let version = 'old'

  // Three pages of one item each.
  server.respond = (request) => {
    const url = new URL(request.url)
    const page = Number(url.searchParams.get('page') ?? 1)

    return url.pathname === '/items'
      ? {
        ...listPage(),
        props: { errors: {}, items: { data: [`${version} ${page}`] } },
        ...(request.headers['x-inertia-reset'] ? {} : { mergeProps: ['items.data'] }),
        scrollProps: {
          items: { pageName: 'page', previousPage: null, nextPage: page < 3 ? page + 1 : null, currentPage: page, reset: false },
        },
      }
      : respond(request)
  }

  const text = () => container.querySelector('p').textContent

  try {
    router.visit(login)
    await until(() => container.textContent === 'Login')
    router.visit(list)
    await until(() => tab.url === list && container.querySelector('p') !== null)

    for (const page of [2, 3]) {
      router.reload({ data: { page }, only: ['items'], preserveUrl: true })
      await until(() => text().endsWith(`old ${page}`))
    }

    router.visit(item)
    await until(() => dialog()?.textContent === 'Item 1')

    version = 'new'

    const shown = new Set()
    const watch = setInterval(() => shown.add(text()))

    modal.redirect()
    await until(() => dialog() === null && text().startsWith('new'))
    clearInterval(watch)
    shown.add(text())

    assert.deepEqual([...shown], ['old 1,old 2,old 3', 'new 1,new 2,new 3'])
  } finally {
    server.respond = respond
  }
})
