import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBrowser } from './testing/serverRendered.js'

const dialog = '<!--$--><section><!--$--><dialog>Item 1 open</dialog><!--/$--></section><!--/$-->'
const browser = startBrowser(dialog)

const { createInertiaApp } = await import('@inertiajs/react')
const { createElement: h, useEffect } = await import('react')
const { hydrateRoot } = await import('react-dom/client')
const { setupModal, useModal } = await import('./react/index.js')

let modalsMounted = 0

const Show = ({ title }) => {
  useEffect(() => {
    modalsMounted++
  }, [])

  return h('dialog', null, `${title} ${useModal().show ? 'open' : 'closed'}`)
}

const pages = { 'Items/Show': Show, 'Items/Index': () => h('p', null, 'items') }
const wrapper = ({ children }) => h('section', null, children)

test('the browser takes over a modal that the server rendered, and adds the page behind it', async (context) => {
  const errors = []
  const error = context.mock.method(console, 'error', () => {})

  await createInertiaApp({
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ el, App, props }) => hydrateRoot(el, setupModal(h(App, props), { wrapper }), {
      onRecoverableError: ({ message }) => errors.push(message),
    }),
  })

  assert.equal(browser.html(), dialog)

  await browser.shows(dialog.replace('<section>', '<p>items</p><section>'))

  assert.equal(modalsMounted, 1)
  assert.deepEqual(errors, [])
  assert.deepEqual(error.mock.calls, [])
})
