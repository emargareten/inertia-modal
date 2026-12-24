import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBrowser } from './testing/serverRendered.js'

// What a server renders for a modal in a `<Teleport>`: only its place, inside the wrapper.
const browser = startBrowser('<!--[--><!----><!--[--><!--teleport start--><!--teleport end--><!--]--><!--]-->')

const { createInertiaApp } = await import('@inertiajs/vue3')
const { createSSRApp, Fragment, h, onMounted, Teleport } = await import('vue')
const { modal, useModal } = await import('./vue/index.js')

let modalsMounted = 0

const Show = {
  props: ['title'],
  setup(props) {
    const { show } = useModal()
    onMounted(() => modalsMounted++)

    return () => h(Teleport, { to: 'body' }, [h('div', { class: 'dialog' }, `${props.title} ${show.value ? 'open' : 'closed'}`)])
  },
}

const pages = { 'Items/Show': Show, 'Items/Index': { render: () => h('p', 'items') } }
const wrapper = { render() { return h(Fragment, this.$slots.default()) } }

test('a modal in a teleport that the server rendered leaves the app alone', async (context) => {
  const warn = context.mock.method(console, 'warn', () => {})
  const error = context.mock.method(console, 'error', () => {})

  await createInertiaApp({
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ el, App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal, { wrapper }).mount(el),
  })

  await browser.shows('<!--[--><p>items</p><!--teleport start--><!--teleport end--><!--]-->')

  assert.equal(document.querySelector('.dialog').textContent, 'Item 1 open')
  assert.equal(document.querySelector('.dialog').parentNode, document.body)
  assert.equal(modalsMounted, 1)
  assert.deepEqual([...warn.mock.calls, ...error.mock.calls].map(({ arguments: [message] }) => String(message).slice(0, 200)), [])
})
