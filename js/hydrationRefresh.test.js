import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBrowser } from './testing/serverRendered.js'

const link = (url) => `<a href="${url}">Back</a>`
const dialog = (url) => `<section><dialog>${link(url)}${link(url)}${link(url)}</dialog></section>`
const browser = startBrowser(`<!--[--><!---->${dialog('/items')}<!--]-->`)

// A refresh, which the server can't tell apart from opening a shared link.
window.sessionStorage.setItem('inertia-modal-open', JSON.stringify({
  url: 'https://app.test/items/1',
  closeURLs: ['https://app.test/items?filter=done'],
  backdropURL: '/items?filter=done',
  openedOver: '/items?filter=done',
}))

const { createInertiaApp } = await import('@inertiajs/vue3')
const { createSSRApp, defineAsyncComponent, h, nextTick, ref, Suspense } = await import('vue')
const { modal, usePageUrl } = await import('./vue/index.js')

let urlAtMount

const Back = {
  setup() {
    const url = usePageUrl()
    urlAtMount = url.value

    return () => h('a', { href: url.value }, 'Back')
  },
}

// These take over their HTML after the page behind the modal arrived.
const wait = () => new Promise((resolve) => setTimeout(resolve, 50))

const BackInTemplate = defineAsyncComponent(async () => {
  await wait()

  return { render: () => h('a', { href: usePageUrl().value }, 'Back') }
})

const LateBack = {
  async setup() {
    const url = usePageUrl()
    await wait()

    return () => h('a', { href: url.value }, 'Back')
  },
}

const Show = {
  props: ['title'],
  render: () => h('dialog', [h(Back), h(BackInTemplate), h(Suspense, null, { default: () => h(LateBack) })]),
}

const pages = { 'Items/Show': Show, 'Items/Index': { render: () => h('p', 'items') } }

const isHidden = ref(false)
const wrapper = { render() { return h('section', isHidden.value ? [] : this.$slots.default()) } }

test('a modal that the server rendered gets the URL of the page from before a refresh', async (context) => {
  const warn = context.mock.method(console, 'warn', () => {})
  const error = context.mock.method(console, 'error', () => {})

  await createInertiaApp({
    progress: false,
    resolve: (name) => pages[name],
    setup: ({ el, App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal, { wrapper }).mount(el),
  })

  await browser.shows(`<!--[--><p>items</p>${dialog('/items?filter=done')}<!--]-->`)

  assert.deepEqual([...warn.mock.calls, ...error.mock.calls], [])
})

test('the modal has the URL right away when it mounts again', async () => {
  isHidden.value = true
  await browser.shows('<!--[--><p>items</p><section></section><!--]-->')

  isHidden.value = false
  await nextTick()

  assert.equal(urlAtMount, '/items?filter=done')
})
