import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createInertiaApp } from '@inertiajs/vue3'
import { createSSRApp, Fragment, h, Teleport } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { modal, useModal, usePageUrl } from './vue/index.js'

const Dialog = {
  props: ['secret'],
  setup: ({ secret }) => () => useModal().show.value ? h('div', secret) : null,
}

const Page = { render: () => h('p', 'page') }

const resolve = (name) => name === 'Dialog' ? Dialog : Page

const render = async (url, props = {}, component = 'Page', options = { resolve }) => {
  const { body } = await createInertiaApp({
    page: { component, url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve,
    setup: ({ App, props, plugin }) => createSSRApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal, options),
  })

  // The page data is a part of the HTML as well.
  return body.replace(/<script.*?<\/script>/s, '')
}

const modalFor = (user) => ({
  _modal: { component: 'Dialog', baseUrl: '/items', props: { secret: `secret of ${user}` } },
})

test('a server never renders the modal of another request', async () => {
  for (const props of [modalFor('Ann'), modalFor('Bob'), {}, {}]) {
    const html = await render('/items', props)

    assert.match(html, /<p>page<\/p>/)
    assert.doesNotMatch(html, /secret/)

    await new Promise((resolve) => setTimeout(resolve))
  }
})

test('a server renders a modal that is opened directly, inside the wrapper', async () => {
  const wrapper = { render() { return h('section', this.$slots.default()) } }

  for (const user of ['Ann', 'Bob']) {
    const { _modal: opened } = modalFor(user)
    const html = await render('/items', { _modal: { ...opened, direct: true } }, 'Dialog', { wrapper })

    assert.match(html, new RegExp(`<section><div>secret of ${user}</div></section>`))
  }

  // The app may load modals in another way than pages, which only happens in the browser.
  assert.doesNotMatch(await render('/items', { _modal: { ...modalFor('Ann')._modal, direct: true } }, 'Dialog'), /secret/)
  assert.doesNotMatch(await render('/items', modalFor('Ann')), /secret/)
})

test('a server only renders the place of a teleport', async () => {
  // The browser recognizes this, see `teleport.test.js`.
  const wrapper = { render() { return h(Fragment, this.$slots.default()) } }
  const { body } = await createInertiaApp({
    page: { component: 'Show', url: '/items', version: null, props: { errors: {}, _modal: { ...modalFor('Ann')._modal, direct: true } } },
    render: renderToString,
    resolve: () => ({ render: () => h(Teleport, { to: 'body' }, [h('div', 'dialog')]) }),
    setup: ({ App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal, { wrapper }),
  })

  assert.ok(body.includes('<!--[--><!----><!--[--><!--teleport start--><!--teleport end--><!--]--><!--]-->'))
})

test('a server gives pages and modals the URL of the page', async () => {
  const urls = []
  const Reader = { setup: () => () => h('p', urls.push(usePageUrl().value)) }

  const renderPage = (url, props) => createInertiaApp({
    page: { component: 'Reader', url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve: () => Reader,
    setup: ({ App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal),
  })

  await renderPage('/items?filter=done')

  for (const baseUrl of ['https://app.test/items', '/items', '../items', '?tab=files']) {
    await renderPage('/items/1', { _modal: { component: 'Reader', baseUrl, props: {}, direct: true } })
  }

  assert.deepEqual(urls, ['/items?filter=done', '/items', '/items', '/items', '/items/1?tab=files'])
})

test('a server keeps the modals and URLs of requests at the same time apart', async () => {
  const waiting = []
  const wrapper = {
    async setup(props, { slots }) {
      await new Promise((resolve) => waiting.push(resolve))

      return () => h('section', slots.default())
    },
  }
  const Show = { props: ['secret'], setup: () => () => h('div', `${useModal().props.value.secret} over ${usePageUrl().value}`) }

  const requests = ['Ann', 'Bob'].map((user) => createInertiaApp({
    page: { component: 'Show', url: '/items', version: null, props: { errors: {}, _modal: { ...modalFor(user)._modal, baseUrl: `/${user}`, direct: true } } },
    render: renderToString,
    resolve: () => Show,
    setup: ({ App, props, plugin }) => createSSRApp({ render: () => h(App, props) }).use(plugin).use(modal, { wrapper }),
  }))

  while (waiting.length < 2) {
    await new Promise((resolve) => setTimeout(resolve))
  }

  waiting.forEach((resolve) => resolve())

  const [ann, bob] = await Promise.all(requests)

  assert.match(ann.body, /<div>secret of Ann over \/Ann<\/div>/)
  assert.match(bob.body, /<div>secret of Bob over \/Bob<\/div>/)
})

test("a server renders pages with Inertia's automatic setup", async () => {
  const renderPage = await createInertiaApp({ resolve, withApp: (app) => app.use(modal) })
  const { body } = await renderPage({ component: 'Page', url: '/items', version: null, props: { errors: {}, ...modalFor('Ann') } }, renderToString)
  const html = body.replace(/<script.*?<\/script>/s, '')

  assert.match(html, /<p>page<\/p>/)
  assert.doesNotMatch(html, /secret/)
})
