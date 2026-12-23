import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createInertiaApp } from '@inertiajs/vue3'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { modal, useModal } from './vue/index.js'

const Dialog = {
  props: ['secret'],
  setup: ({ secret }) => () => useModal().show.value ? h('div', secret) : null,
}

const Page = { render: () => h('p', 'page') }

const resolve = (name) => name === 'Dialog' ? Dialog : Page

const render = async (url, props = {}) => {
  const { body } = await createInertiaApp({
    page: { component: 'Page', url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve,
    setup: ({ App, props, plugin }) => createSSRApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal, { resolve }),
  })

  // The page data is a part of the HTML as well.
  return body.replace(/<script.*?<\/script>/s, '')
}

const modalFor = (user) => ({
  modal: { component: 'Dialog', key: user, redirectURL: '/items', props: { secret: `secret of ${user}` } },
})

test('a server never renders the modal of another request', async () => {
  for (const props of [modalFor('Ann'), modalFor('Bob'), {}, {}]) {
    const html = await render('/items', props)

    assert.match(html, /<p>page<\/p>/)
    assert.doesNotMatch(html, /secret/)

    await new Promise((resolve) => setTimeout(resolve))
  }
})

test("a server renders pages with Inertia's automatic setup", async () => {
  const renderPage = await createInertiaApp({ resolve, withApp: (app) => app.use(modal) })
  const { body } = await renderPage({ component: 'Page', url: '/items', version: null, props: { errors: {}, ...modalFor('Ann') } }, renderToString)
  const html = body.replace(/<script.*?<\/script>/s, '')

  assert.match(html, /<p>page<\/p>/)
  assert.doesNotMatch(html, /secret/)
})
