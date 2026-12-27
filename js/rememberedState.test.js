import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// Its own app, with a page and modals that remember what the user types.
const { createInertiaApp, router, useForm, useRemember } = await import('@inertiajs/vue3')
const { h, ref } = await import('vue')
const { modal, openModal, useModal } = await import('./vue/index.js')

const list = `${origin}/users`
const other = `${origin}/reports`
const edit = (name) => `${list}/${name}`
const returnHere = { 'X-Inertia-Modal-Return': 'true' }

let search
let form
let current

const pages = {
  Users: {
    setup() {
      search = useRemember(ref(''), 'search')

      return () => h('p', 'users')
    },
  },
  Reports: { render: () => h('p', 'reports') },
  Edit: {
    props: ['name'],
    setup(props) {
      current = useModal()
      form = useForm('EditUser', { name: props.name })

      return () => h('dialog', props.name)
    },
  },
  Role: {
    setup() {
      current = useModal()

      return () => h('dialog', 'role')
    },
  },
}

const answer = (component, url, props = {}) => ({
  component, props: { errors: {}, ...props }, url: url.replace(origin, ''), version: null,
})

const answerModal = (component, url, props = {}) => ({
  header: 'x-inertia-modal',
  ...answer(component, url, { _modal: { component, baseUrl: list, props } }),
})

const respond = ({ url }) => {
  if ([list, other].includes(url)) {
    return answer(url === list ? 'Users' : 'Reports', url)
  }

  return url.endsWith('/role') ? answerModal('Role', url) : answerModal('Edit', url, { name: url.split('/').at(-1) })
}

const shows = () => screen.innerHTML.replaceAll('<!---->', '')

const visit = async (url, options) => {
  router.visit(url, options)
  await settle()
}

/** Wait until the modal has animated out. */
const closed = async () => {
  for (let tries = 0; shows().includes('dialog'); tries++) {
    assert.ok(tries < 200, 'The modal did not close')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  await settle()
}

const type = async (name) => {
  form.name = name
  await settle()
}

window.history.replaceState(null, '', list)

server.respond = respond

await createInertiaApp({
  page: answer('Users', list),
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
  await visit(other)
  await visit(list)
})

after(() => router.flushAll())

const ways = {
  'close()': () => current.close(),
  'close() without a refresh': () => current.close({ refresh: false }),
  'leave()': () => current.leave(),
  'a link to the page': () => router.visit(list),
  'a link to another page': () => router.visit(other),
  // The form is still there while the modal animates out, and is remembered again.
  'a form that leads to the page': () => {
    server.respond = (request) => request.method === 'POST' ? answer('Users', list) : respond(request)
    form.post(edit('ann'))
  },
  'a form that leads to another page': () => {
    server.respond = (request) => request.method === 'POST' ? answer('Reports', other) : respond(request)
    form.post(edit('ann'))
  },
}

for (const [name, close] of Object.entries(ways)) {
  test(`a modal does not start with the input of one that was closed by ${name}`, async () => {
    await visit(edit('ann'))
    await type('Ann changed')
    close()
    await closed()

    await visit(edit('ben'))
    assert.equal(form.name, 'ben')
  })
}

test('a modal does not start with the input of the one that it replaces', async () => {
  await visit(edit('ann'))
  await type('Ann changed')
  await visit(edit('ben'))
  assert.equal(form.name, 'ben')

  await type('Ben changed')
  openModal('/users/new', 'Edit', { props: { name: 'new' } })
  await settle()
  assert.equal(form.name, 'new')
})

test('a modal that opens without a request does not start with the input of a closed one', async () => {
  for (const name of ['first', 'second']) {
    openModal(edit(name), 'Edit', { props: { name } })
    await settle()
    assert.equal(form.name, name)

    await type('typed')
    current.leave()
    await settle()
  }
})

test('a modal that the user returns to still has its input', async () => {
  await visit(edit('ann'))
  await type('Ann changed')
  await visit(`${list}/role`, { headers: returnHere })
  assert.equal(shows(), '<p>users</p><dialog>role</dialog>')

  current.leave()
  await settle()
  assert.equal(shows(), '<p>users</p><dialog>ann</dialog>')
  assert.equal(form.name, 'Ann changed')

  current.leave()
  await settle()
  await visit(edit('ben'))
  assert.equal(form.name, 'ben')
})

test('a page keeps its own input when a closed modal had a form with the same name', async () => {
  await visit(edit('ann'))
  current.leave()
  await settle()

  await visit(other)
  router.remember('typed', 'EditUser')
  await settle()
  await visit(`${list}/role`)
  current.leave()
  await settle()

  assert.equal(router.restore('EditUser'), 'typed')
})

test('a modal keeps its input when it loads again', async () => {
  await visit(edit('ann'))
  await type('Ann changed')
  router.reload()
  await settle()

  assert.equal(router.restore('EditUser').data.name, 'Ann changed')
})

test('the page still remembers its own, also what changes while a modal is open', async () => {
  search.value = 'a'
  await settle()
  await visit(edit('ann'))
  assert.equal(router.restore('search'), 'a')

  search.value = 'ab'
  await settle()
  current.leave()
  await settle()
  assert.equal(router.restore('search'), 'ab')
  assert.equal(router.restore('EditUser'), undefined)
})

for (const [name, from] of [['another page', other], ['the same page with a filter', `${list}?page=2`]]) {
  test(`the base page that a modal shows instead of ${name} remembers its own as well`, async () => {
    server.respond = (request) => {
      const response = request.url === from ? { ...respond({ url: from.replace('?page=2', '') }), url: from.replace(origin, '') } : respond(request)

      // Like `refreshPage(base: true)`.
      if (request.url === edit('ann')) {
        Object.assign(response.props._modal, { forceBase: true, refreshPage: true })
      }

      return response
    }

    await visit(from)
    await visit(edit('ann'))
    assert.equal(shows(), '<p>users</p><dialog>ann</dialog>')

    search.value = 'typed'
    await settle()
    current.leave()
    await settle()
    assert.equal(tab.url, list)
    assert.equal(router.restore('search'), 'typed')
    assert.equal(router.restore('EditUser'), undefined)

    await visit(edit('ben'))
    assert.equal(form.name, 'ben')
    current.leave()
    await settle()
    assert.equal(router.restore('search'), 'typed')
  })
}
