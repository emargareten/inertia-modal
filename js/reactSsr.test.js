import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createInertiaApp } from '@inertiajs/react'
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import { setupModal, useModal, usePageUrl } from './react/index.js'

const Dialog = ({ secret }) => useModal().show ? h('div', null, secret) : null

const Page = () => h('p', null, 'page')

// Shows the props of the modal of the page outside the modal, like a title in the layout.
const TitledPage = () => h('h1', null, useModal().props?.secret ?? 'no modal')

const resolve = (name) => ({ Dialog, TitledPage })[name] ?? Page

const render = async (url, props = {}, component = 'Page', options = { resolve }) => {
  const { body } = await createInertiaApp({
    page: { component, url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve,
    setup: ({ App, props }) => setupModal(h(App, props), options),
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
  const wrapper = ({ children }) => h('section', null, children)

  for (const user of ['Ann', 'Bob']) {
    const { _modal: modal } = modalFor(user)
    const html = await render('/items', { _modal: { ...modal, direct: true } }, 'Dialog', { wrapper })

    assert.match(html, new RegExp(`<section>.*<div>secret of ${user}</div>.*</section>`))
  }

  // The app may load modals in another way than pages, which only happens in the browser.
  assert.doesNotMatch(await render('/items', { _modal: { ...modalFor('Ann')._modal, direct: true } }, 'Dialog'), /<(div>secret|!--\$)/)
  assert.doesNotMatch(await render('/items', modalFor('Ann')), /secret/)
})

test('useModal() gives the props of the modal of the page being rendered, like the browser does', async () => {
  for (const [props, title] of [[modalFor('Ann'), 'secret of Ann'], [{}, 'no modal'], [modalFor('Bob'), 'secret of Bob']]) {
    const html = await render('/items', props, 'TitledPage')

    assert.match(html, new RegExp(`<h1>${title}</h1>`))
  }
})

test('a server gives pages and modals the URL of the page', async () => {
  const urls = []
  const Reader = () => h('p', null, urls.push(usePageUrl()))

  const renderPage = (url, props) => createInertiaApp({
    page: { component: 'Reader', url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve: () => Reader,
    setup: ({ App, props }) => setupModal(h(App, props)),
  })

  await renderPage('/items?filter=done')
  await renderPage('/items/1', { _modal: { component: 'Reader', baseUrl: 'https://app.test/items', props: {}, direct: true } })

  assert.deepEqual(urls, ['/items?filter=done', '/items'])
})

test("a server renders pages with Inertia's automatic setup", async () => {
  const renderPage = await createInertiaApp({ resolve, strictMode: true, withApp: (app) => setupModal(app) })
  const { body } = await renderPage({ component: 'Page', url: '/items', version: null, props: { errors: {}, ...modalFor('Ann') } }, renderToString)
  const html = body.replace(/<script.*?<\/script>/s, '')

  assert.match(html, /<p>page<\/p>/)
  assert.doesNotMatch(html, /secret/)
})
