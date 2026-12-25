import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Its own app, which opens modals without a request.
const { createInertiaApp, router, useForm, usePage } = await import('@inertiajs/vue3')
const { h, watch } = await import('vue')
const { modal, openModal, useModal } = await import('./vue/index.js')

const list = `${origin}/items`

let current
let form

const Create = {
  props: ['type'],
  setup(props) {
    current = useModal()
    form = useForm({ name: '' })

    return () => h('dialog', ['create', props.type, form.errors.name].filter(Boolean).join(' '))
  },
}

const Show = {
  setup() {
    current = useModal()

    return () => h('dialog', 'show')
  },
}

const pages = {
  'Items/Index': { props: ['items', 'stats'], render() { return h('p', [this.items, this.stats].filter(Boolean).join(' ')) } },
  'Items/Create': Create,
  'Items/Show': Show,
}

const page = (component, url, props, rest = {}) => ({
  component, props: { errors: {}, ...props }, url: url.replace(origin, ''), version: null, ...rest,
})

const modalPage = (component, url, props = {}, errors = {}) => ({
  header: 'x-inertia-modal',
  ...page(component, url, { errors, _modal: { component, baseUrl: list, props } }),
})

const respond = ({ url, method, headers }) => {
  if (method === 'POST') {
    return modalPage('Items/Create', `${list}/create`, { type: 'server' }, { name: 'required' })
  }

  if (url === `${list}/1`) {
    return modalPage('Items/Show', url)
  }

  if (url === `${list}/create`) {
    return { ...modalPage('Items/Create', url, { type: 'fresh' }), component: 'Items/Index' }
  }

  return url.endsWith('?filter=open') && !headers['x-inertia-partial-data']
    ? page('Items/Index', url, { items: 'items' }, { deferredProps: { default: ['stats'] } })
    : page('Items/Index', url, { items: 'items', stats: 'stats' })
}

const shows = () => screen.innerHTML.replaceAll('<!---->', '')
const requests = () => server.requests.splice(0).map(({ method, url }) => `${method} ${url.replace(origin, '')}`)

const visit = async (url) => {
  router.visit(url)
  await settle()
}

const open = async (url = '/items/create', options) => {
  openModal(url, 'Items/Create', options)
  await settle()
}

const leave = async () => {
  current.leave()
  await settle()
}

server.respond = respond

assert.throws(() => openModal('/items/create', 'Items/Create'), /Set up Inertia Modal first/)

window.history.replaceState(null, '', list)

await createInertiaApp({
  page: page('Items/Index', list, { items: 'items', stats: 'stats' }),
  progress: false,
  resolve: (name) => pages[name],
  setup: ({ App, props, plugin }) => createAppOnScreen({ render: () => h(App, props) })
    .use(plugin)
    .use(modal)
    .mount(screen),
})

await settle()

beforeEach(async () => {
  server.respond = respond
  await visit(`${list}?filter=done`)
  requests()
})

after(() => router.flushAll())

test('a modal opens over the page without a request, also with the back and forward buttons', async () => {
  const { position } = tab

  await open(`${origin}/items/create?a=1#name`, { props: { type: 'new' } })

  assert.equal(shows(), '<p>items stats</p><dialog>create new</dialog>')
  assert.equal(tab.url, `${origin}/items/create?a=1#name`)
  assert.equal(usePage().url, '/items/create?a=1#name')
  assert.equal(tab.position, position + 1)

  await tab.go(-1)
  assert.equal(current.show.value, false)
  assert.equal(tab.url, `${list}?filter=done`)

  await tab.go(1)
  assert.equal(current.show.value, true)
  assert.deepEqual(requests(), [])
})

test('it opens at the URL of a route object', async () => {
  await open({ url: '/items/create?a=1', method: 'get' })

  assert.equal(shows(), '<p>items stats</p><dialog>create</dialog>')
  assert.equal(tab.url, `${origin}/items/create?a=1`)
})

test('it closes to the page that it opened over, and leaves the browser history', async () => {
  const { position } = tab

  await open()
  await leave()

  assert.equal(shows(), '<p>items stats</p>')
  assert.equal(tab.url, `${list}?filter=done`)
  assert.equal(tab.position, position)
  assert.equal(requests()[0], 'GET /items?filter=done')
})

test('its form stays when the server answers with validation errors', async () => {
  await open('/items/create', { props: { type: 'new' } })
  form.name = 'typed'
  form.post(list)
  await settle()

  assert.equal(shows(), '<p>items stats</p><dialog>create server required</dialog>')
  assert.equal(form.name, 'typed')
  assert.equal(tab.url, `${origin}/items/create`)
})

test('it replaces the modal on the screen, or returns to it', async () => {
  await visit(`${list}/1`)
  await open()
  assert.equal(shows(), '<p>items stats</p><dialog>create</dialog>')

  await leave()
  assert.equal(shows(), '<p>items stats</p>')

  await visit(`${list}/1`)
  await open('/items/create', { headers: { 'X-Inertia-Modal-Return': 'true' } })
  await leave()
  assert.equal(shows(), '<p>items stats</p><dialog>show</dialog>')

  await leave()
  assert.equal(shows(), '<p>items stats</p>')
})

test('a visit that is still on its way does not close it', async () => {
  await visit(`${list}/1`)

  const answer = Promise.withResolvers()

  server.respond = () => answer.promise
  await leave()
  await open()
  answer.resolve(page('Items/Index', `${list}?filter=done`, { items: 'late' }))
  await settle()

  assert.equal(shows(), '<p>items stats</p><dialog>create</dialog>')
  assert.equal(tab.url, `${origin}/items/create`)
})

for (const [moment, onClose] of Object.entries({
  'when the page shows': (callback) => {
    const stop = watch(() => usePage().props._modal, () => {
      stop()
      callback()
    })
  },
  'on success': (callback) => document.addEventListener('inertia:success', callback, { once: true }),
  'after a visit that came first': (callback) => document.addEventListener('inertia:success', () => {
    // Inertia 3.0 can only cancel a visit once it has sent the request.
    router.visit(`${list}/1`, { onStart: () => setImmediate(callback) })
  }, { once: true }),
  'right after success': (callback) => document.addEventListener('inertia:success', () => setTimeout(callback), { once: true }),
})) {
  test(`it gets its own history entry when the previous modal closes, ${moment}`, async () => {
    const { position } = tab

    await open()
    onClose(() => openModal('/items/create', 'Items/Create', { props: { type: 'next' } }))
    await leave()
    await settle()

    assert.equal(shows(), '<p>items stats</p><dialog>create next</dialog>')
    assert.equal(tab.url, `${origin}/items/create`)
    assert.equal(tab.position, position + 1)

    await leave()
    assert.equal(tab.url, `${list}?filter=done`)
    assert.equal(tab.position, position)
  })
}

test('a visit right after it still goes ahead', async () => {
  openModal('/items/create', 'Items/Create')
  await visit(`${list}/1`)

  assert.equal(shows(), '<p>items stats</p><dialog>show</dialog>')
  assert.deepEqual(requests(), ['GET /items/1'])
})

for (const [callback, method] of [['onSuccess', 'put'], ['onError', 'post']]) {
  test(`a visit that opens it in ${callback} is not cancelled`, async () => {
    const calls = []

    router[method](list, {}, {
      [callback]: () => openModal('/items/create', 'Items/Create'),
      onCancel: () => calls.push('cancelled'),
      onFinish: ({ completed }) => calls.push(completed ? 'completed' : 'finished'),
    })
    await settle()

    assert.deepEqual(calls, ['completed'])
  })
}

test('it opens from the callback of a visit that is cancelled', async () => {
  router.visit(`${list}/1`, { onCancel: () => openModal('/items/create', 'Items/Create') })
  await new Promise((resolve) => setImmediate(resolve))
  router.cancelAll()
  await settle()

  assert.equal(shows(), '<p>items stats</p><dialog>create</dialog>')
})

test('it keeps a prop of the page that changed right before', async () => {
  router.replaceProp('items', 'changed')
  await open()

  assert.equal(shows(), '<p>changed stats</p><dialog>create</dialog>')
})

test('it opens over the page that the app changed to right before', async () => {
  router.push({ url: '/items?tab=2', component: 'Items/Index', props: { errors: {}, items: 'pushed' } })
  await open()
  assert.equal(shows(), '<p>pushed</p><dialog>create</dialog>')

  await leave()
  assert.equal(tab.url, `${list}?tab=2`)
})

test('its props load again after it replaced a modal with the same URL', async () => {
  await open()
  await open('/items/create', { props: { type: 'next' } })
  router.reload({ only: ['_modal.props.type'] })
  await settle()

  assert.equal(shows(), '<p>items stats</p><dialog>create fresh</dialog>')
})

test('the deferred props of the page still arrive', async () => {
  const answer = Promise.withResolvers()

  server.respond = (request) => request.headers['x-inertia-partial-data']
    ? answer.promise.then(() => respond(request))
    : respond(request)
  await visit(`${list}?filter=open`)
  await open()
  assert.equal(shows(), '<p>items</p><dialog>create</dialog>')

  answer.resolve()
  await settle()
  assert.equal(shows(), '<p>items stats</p><dialog>create</dialog>')
})
