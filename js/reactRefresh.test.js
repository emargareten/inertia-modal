import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin, server } from './testing/browser.js'

window.sessionStorage.setItem('inertia-modal-open', JSON.stringify({
  url: `${origin}/tasks/5`,
  redirects: [`${origin}/items?filter=done`],
  backdropURL: '/items?filter=done',
  openedOver: '/items?filter=done',
}))
window.history.replaceState(null, '', '/tasks/5')

// Its own app, which starts with the refresh. Inertia looks for a browser while it loads, so it
// comes after the fake one.
const { App, createInertiaApp } = await import('@inertiajs/react')
const { createElement: h, useEffect } = await import('react')
const { setupModal, useModal } = await import('./react/index.js')
const { root, shows } = await import('./testing/reactRenderer.js')

const Task = () => {
  const { redirect } = useModal()

  useEffect(() => redirect(), [])

  return h('dialog', null, 'Task 5')
}

const Items = ({ items }) => h('p', null, items)

server.respond = ({ url }) => {
  const path = url.replace(origin, '')

  return { component: 'Items', props: { errors: {}, items: path }, url: path, version: null }
}

test('a modal that closes as soon as it mounts leads to the page from before a refresh', async () => {
  await createInertiaApp({
    page: {
      component: 'Task',
      props: { errors: {}, _modal: { component: 'Task', key: 'fresh', redirectURL: `${origin}/projects`, props: {}, direct: true } },
      url: '/tasks/5',
      version: null,
    },
    progress: false,
    resolve: (name) => ({ Task, Items })[name],
    setup: ({ props }) => root.render(setupModal(h(App, props))),
  })

  await shows('<p>/items?filter=done</p>', `${origin}/items?filter=done`)

  assert.ok(!server.requests.some(({ url }) => url.includes('/projects')))
})
