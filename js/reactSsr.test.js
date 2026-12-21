import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createInertiaApp } from '@inertiajs/react'
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import { Modal, setupModal, useModal } from './react/index.js'

const Dialog = ({ secret }) => useModal().show ? h('div', null, secret) : null

const Page = () => h('main', null, h('p', null, 'page'), h(Modal))

// Shows the props of the modal of the page outside the modal, like a title in the layout.
const TitledPage = () => h('main', null, h('h1', null, useModal().props?.secret ?? 'no modal'), h(Modal))

const resolve = (name) => ({ Dialog, TitledPage })[name] ?? Page

const render = async (url, props = {}, component = 'Page') => {
  const { body } = await createInertiaApp({
    page: { component, url, version: null, props: { errors: {}, ...props } },
    render: renderToString,
    resolve,
    setup: ({ App, props }) => {
      setupModal({ resolve, page: props.initialPage })

      return h(App, props)
    },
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

test('useModal() gives the props of the modal of the page being rendered, like the browser does', async () => {
  for (const [props, title] of [[modalFor('Ann'), 'secret of Ann'], [{}, 'no modal'], [modalFor('Bob'), 'secret of Bob']]) {
    const html = await render('/items', props, 'TitledPage')

    assert.match(html, new RegExp(`<h1>${title}</h1>`))
  }
})

