import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBrowser } from './testing/serverRendered.js'

const dialog = '<section><dialog>Item 1 open</dialog></section>'
const browser = startBrowser(`<!--[--><!---->${dialog}<!--]-->`)

const { createInertiaApp } = await import('@inertiajs/vue3')
const { createSSRApp, h, onMounted } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

let modalsMounted = 0

const Show = {
  props: ['title'],
  setup(props) {
    const { show } = useModal()
    onMounted(() => modalsMounted++)

    return () => h('dialog', `${props.title} ${show.value ? 'open' : 'closed'}`)
  },
}

const pages = { 'Items/Show': Show, 'Items/Index': { render: () => h('p', 'items') } }
const wrapper = { render() { return h('section', this.$slots.default()) } }

test('the browser takes over a modal that the server rendered, and adds the page behind it', async (context) => {
  const warn = context.mock.method(console, 'warn', () => {})
  const error = context.mock.method(console, 'error', () => {})

  await createInertiaApp({
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ el, App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal, { wrapper }).mount(el),
  })

  assert.equal(browser.html(), `<!--[--><!---->${dialog}<!--]-->`)

  await browser.shows(`<!--[--><p>items</p>${dialog}<!--]-->`)

  assert.equal(modalsMounted, 1)
  assert.deepEqual([...warn.mock.calls, ...error.mock.calls], [])
})
