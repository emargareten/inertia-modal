import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server, settle, tab } from './testing/browser.js'
import { createAppOnScreen, screen } from './testing/renderer.js'

// A modal with a modal beneath it, and a filter that was applied to the page while it was open.
window.sessionStorage.setItem('inertia-modal-open', JSON.stringify({
  url: `${origin}/tasks/5?tab=files`,
  redirects: [`${origin}/items/1`, `${origin}/items`],
  backdropURL: '/items?filter=done#archive',
  openedOver: '/items',
}))
window.history.replaceState(null, '', '/tasks/5?tab=files')

const { createInertiaApp, usePage } = await import('@inertiajs/vue3')
const { h, onMounted } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

let closesTo

const Task = {
  props: ['title', 'comments'],
  setup(props) {
    // A modal may close as soon as it mounts.
    onMounted(() => {
      closesTo = usePage().props._modal.redirectURL
    })

    return () => h('dialog', [props.title, props.comments].filter(Boolean).join(' '))
  },
}

const Items = { props: ['items'], render() { return h('p', this.items) } }

const path = (url) => url.replace(origin, '')

/** The server answers with the base URL of the modal, since it knows no other. */
const directPage = {
  component: 'Task',
  props: {
    errors: {},
    _modal: { component: 'Task', key: 'fresh', redirectURL: `${origin}/projects/1`, props: { title: 'Task 5' }, direct: true },
  },
  deferredProps: { default: ['_modal.props.comments'] },
  url: '/tasks/5?tab=files',
  version: null,
}

server.respond = ({ url, headers }) => headers['x-inertia-partial-data']
  ? {
      header: 'x-inertia-modal',
      ...directPage,
      deferredProps: undefined,
      component: headers['x-inertia-partial-component'],
      props: { _modal: { component: 'Task', props: { comments: 'comments' } } },
    }
  : { component: 'Items', props: { errors: {}, items: path(url) }, url: path(url), version: null }

const stored = () => JSON.parse(window.sessionStorage.getItem('inertia-modal-open'))

test('a modal has the same page and modal behind it after a refresh', async () => {
  await createInertiaApp({
    page: directPage,
    progress: false,
    resolve: (name) => ({ Task, Items })[name],
    setup: ({ App, props, plugin }) => createAppOnScreen({ render: () => h(App, props) }).use(plugin).use(modal).mount(screen),
  })

  assert.equal(closesTo, `${origin}/items/1`)

  await settle()

  assert.equal(screen.innerHTML, '<p>/items?filter=done</p><dialog>Task 5 comments</dialog>')
  assert.equal(tab.url, `${origin}/tasks/5?tab=files`)

  // Neither the base URL nor the modal beneath, and the deferred props of the modal once.
  assert.deepEqual(server.requests.map(({ url }) => path(url)).sort(), ['/items?filter=done', '/tasks/5?tab=files'])

  // Ready for the next refresh.
  assert.deepEqual(stored(), {
    url: `${origin}/tasks/5?tab=files`,
    redirects: [`${origin}/items/1`, `${origin}/items`],
    backdropURL: '/items?filter=done#archive',
    openedOver: '/items',
  })

  useModal().redirect()
  await settle()

  assert.equal(tab.url, `${origin}/items/1`)
  assert.equal(server.requests.at(-1).headers['x-inertia-modal-redirect'], `${origin}/items`)
  assert.equal(stored(), null)
})
