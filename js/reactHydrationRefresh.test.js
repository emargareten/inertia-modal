import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBrowser } from './testing/serverRendered.js'

const dialog = (url) => `<!--$--><dialog><a href="${url}">Back</a></dialog><!--/$-->`
const browser = startBrowser(dialog('/items'))

// A refresh, which the server can't tell apart from opening a shared link.
window.sessionStorage.setItem('inertia-modal-open', JSON.stringify({
  url: 'https://app.test/items/1',
  closeURLs: ['https://app.test/items?filter=done'],
  backdropURL: '/items?filter=done',
  openedOver: '/items?filter=done',
}))

const { createInertiaApp } = await import('@inertiajs/react')
const { createElement: h } = await import('react')
const { hydrateRoot } = await import('react-dom/client')
const { setupModal, usePageUrl } = await import('./react/index.js')

const Show = () => h('dialog', null, h('a', { href: usePageUrl() }, 'Back'))

const pages = { 'Items/Show': Show, 'Items/Index': () => h('p', null, 'items') }

test('a modal that the server rendered gets the URL of the page from before a refresh', async (context) => {
  const errors = []
  const error = context.mock.method(console, 'error', () => {})

  await createInertiaApp({
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ el, App, props }) => hydrateRoot(el, setupModal(h(App, props)), {
      onRecoverableError: ({ message }) => errors.push(message),
    }),
  })

  await browser.shows(dialog('/items?filter=done').replace('<dialog>', '<p>items</p><dialog>'))

  assert.deepEqual(errors, [])
  assert.deepEqual(error.mock.calls, [])
})
