import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin } from '../testing/browser.js'
import { rememberModal, rememberNextModal, restoreModal } from './rememberedModal.js'

const url = (path) => `${origin}${path}`

/** A modal over a page that was filtered since, and over another modal. */
const task = {
  url: '/tasks/5',
  props: {
    _modal: {
      component: 'Task',
      redirectURL: url('/items/1'),
      redirectStack: [url('/items')],
      backdropURL: '/items?filter=done',
      openedOver: '/items',
    },
  },
}

const fresh = { component: 'Task', key: 'fresh', redirectURL: url('/projects'), direct: true }

/** What the modal gets when the browser loads the URL, where the server only knows its base URL. */
const load = (path, modal = fresh) => {
  window.history.replaceState(null, '', path)

  const page = { url: path, props: { _modal: modal } }

  restoreModal(page)

  const { redirectURL, redirectStack, backdropURL, openedOver } = page.props._modal ?? {}

  return { redirectURL, redirectStack, backdropURL, openedOver }
}

const open = (page) => {
  window.history.replaceState(null, '', page.url)
  rememberModal(page)
}

const { component, ...remembered } = task.props._modal
const unknown = { redirectURL: url('/projects'), redirectStack: undefined, backdropURL: undefined, openedOver: undefined }

test('a modal keeps what is behind it when the browser loads it again', () => {
  open(task)

  assert.deepEqual(load('/tasks/5'), remembered)
  assert.deepEqual(load('/tasks/6'), unknown)

  // It always closes to its base URL.
  assert.deepEqual(load('/tasks/5', { ...fresh, forceBase: true }), {
    redirectURL: url('/projects'), redirectStack: undefined, backdropURL: '/items?filter=done', openedOver: '/items',
  })

  // Together with `refreshBackdrop()`, it also shows its base page, which may not have arrived yet.
  const forced = { ...fresh, forceBase: true, refreshBackdrop: true }

  assert.deepEqual(load('/tasks/5', forced), unknown)
  assert.equal(load('/tasks/5', { ...forced, redirectURL: url('/items') }).backdropURL, '/items?filter=done')
  assert.deepEqual(load('/tasks/5', { ...fresh, refreshBackdrop: true }), remembered)

  // The page behind it is about to make way for the base page.
  open({ ...task, props: { _modal: { ...task.props._modal, refresh: { key: 'task', url: url('/items?filter=new') } } } })
  assert.equal(load('/tasks/5', { ...forced, redirectURL: url('/items?filter=new') }).backdropURL, url('/items?filter=new'))
  open(task)

  // Now a page without a modal, or one from the history, which has these itself.
  assert.equal(load('/tasks/5', null).redirectURL, undefined)
  assert.equal(load('/tasks/5', { ...fresh, backdropURL: '/people' }).backdropURL, '/people')

  open({ url: '/items', props: {} })
  assert.deepEqual(load('/tasks/5'), unknown)
})

test('a modal that is about to load in full closes to where the request says', () => {
  const next = (location, urls, page = { url: '/items', props: {} }) => {
    const [redirect, ...stack] = urls.map(url)

    rememberNextModal(page, location, {
      'X-Inertia-Modal-Redirect': redirect,
      ...(stack.length > 0 && { 'X-Inertia-Modal-Redirect-Stack': JSON.stringify(stack) }),
    })

    return load(new URL(location).pathname)
  }

  assert.deepEqual(next(url('/items/1'), ['/items']), {
    redirectURL: url('/items'), redirectStack: undefined, backdropURL: '/items', openedOver: '/items',
  })

  // The page behind the modal on the screen was filtered.
  assert.deepEqual(next(url('/tasks/6'), ['/items/1', '/items'], task), remembered)

  // Back to a modal beneath, which must not close to itself.
  assert.equal(next(url('/items/1'), ['/items/1', '/items']).redirectURL, url('/items'))

  // Leads to the page, or to another site.
  assert.deepEqual(next(url('/items'), ['/items']), unknown)
  assert.deepEqual(next('https://login.test/items/1', ['/items']), unknown)
})

test('a modal that is about to load in full gets its own base page with `refreshBackdrop()` and `forceBase()`', () => {
  const next = (page) => {
    rememberNextModal(page, url('/tasks/5'), { 'X-Inertia-Modal-Redirect': url('/items') })

    return load('/tasks/5', { ...fresh, redirectURL: url('/items?filter=new'), forceBase: true, refreshBackdrop: true }).backdropURL
  }

  assert.equal(next({ url: '/items?filter=old', props: {} }), undefined)

  // This one was already open, so the page behind it may have been filtered since.
  assert.equal(next(task), '/items?filter=done')
})

test('the modal on the screen is still remembered when another URL turns out to be a download', () => {
  open(task)
  rememberNextModal(task, url('/export'), { 'X-Inertia-Modal-Redirect': url('/items/1') })

  assert.deepEqual(load('/tasks/5'), remembered)

  // The modal opened after all, from another page than when it had to load in full.
  rememberNextModal({ url: '/people', props: {} }, url('/tasks/5'), { 'X-Inertia-Modal-Redirect': url('/people') })
  open(task)

  assert.deepEqual(load('/tasks/5'), remembered)
})
