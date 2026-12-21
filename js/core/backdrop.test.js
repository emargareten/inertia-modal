import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../testing/browser.js'
import { applyBackdrop, backdropURL, closeURL } from './backdrop.js'

const pageWithModal = (overrides = {}) => ({
  component: 'Posts/Index',
  url: '/posts/1',
  props: {
    posts: [{ id: 1 }],
    modal: {
      key: 'modal-1',
      component: 'Posts/Show',
      redirectURL: '/posts',
      props: { comments: [{ id: 1 }] },
    },
  },
  ...overrides,
})

const modalResponse = (overrides = {}) => ({
  component: 'Posts/Show',
  url: '/posts/2',
  props: {
    modal: {
      key: 'modal-2',
      component: 'Posts/Show',
      redirectURL: '/posts',
      props: { comments: [{ id: 2 }] },
    },
  },
  ...overrides,
})

const partialResponse = (overrides = {}) => ({
  component: 'Posts/Index',
  url: '/posts/1',
  props: { modal: { component: 'Posts/Show', props: { comments: [{ id: 2 }] } } },
  ...overrides,
})

test('a modal opens over the page on the screen', () => {
  const page = applyBackdrop(pageWithModal(), modalResponse())

  assert.equal(page.component, 'Posts/Index')
  assert.deepEqual(page.props.posts, [{ id: 1 }])
  assert.equal(page.props.modal.key, 'modal-2')
  assert.deepEqual(page.props.modal.props.comments, [{ id: 2 }])
})

test('the props of a new modal are not merged into those of the previous one', () => {
  const page = applyBackdrop(pageWithModal(), modalResponse({ mergeProps: ['modal.props.comments'] }))

  assert.deepEqual(page.mergeProps, [])
})

test('the props of a modal that shows validation errors instead of another one are not merged', () => {
  const response = modalResponse({ mergeProps: ['modal.props.comments'] })
  Object.assign(response.props.modal, { key: 'modal-1', component: 'Posts/Edit' })

  assert.deepEqual(applyBackdrop(pageWithModal(), response).mergeProps, [])
})

test('a partial reload of the same modal merges its props', () => {
  const page = applyBackdrop(pageWithModal(), partialResponse({ mergeProps: ['modal.props.comments'] }))

  assert.deepEqual(page.mergeProps, ['modal.props.comments'])
})

test('a partial reload of the page and the modal merges the props of the modal', () => {
  const page = applyBackdrop(pageWithModal(), partialResponse({
    props: { posts: [], modal: { props: { comments: [{ id: 2 }] } } },
    mergeProps: ['modal.props.comments'],
  }))

  assert.deepEqual(page.mergeProps, ['modal.props.comments'])
})

test('metadata of the page is kept, except for that of the previous modal', () => {
  const page = applyBackdrop(
    pageWithModal({
      deferredProps: { default: ['modal.props.old', 'stats'], other: ['modal.props.old'] },
      scrollProps: { posts: { pageName: 'page' }, 'modal.props.old': { pageName: 'oldPage' } },
      onceProps: { countries: { prop: 'countries' }, old: { prop: 'modal.props.old' } },
      sharedProps: ['auth'],
    }),
    modalResponse({
      deferredProps: { default: ['modal.props.stats'] },
      scrollProps: { 'modal.props.items': { pageName: 'itemsPage' } },
      sharedProps: ['errors'],
    }),
  )

  assert.deepEqual(page.deferredProps, { default: ['stats', 'modal.props.stats'] })
  assert.deepEqual(page.scrollProps, {
    posts: { pageName: 'page' },
    'modal.props.items': { pageName: 'itemsPage' },
  })
  assert.deepEqual(page.onceProps, { countries: { prop: 'countries' } })
  assert.deepEqual(page.sharedProps, ['auth', 'errors'])
})

test('the deferred props of the page that did not arrive are loaded with the modal', () => {
  const currentPage = pageWithModal({
    props: { posts: [], failed: undefined, nested: { done: 1 } },
    initialDeferredProps: { default: ['posts', 'stats'], other: ['nested.done', 'nested.todo', 'failed'] },
    rescuedProps: ['failed'],
  })

  assert.deepEqual(applyBackdrop(currentPage, modalResponse()).deferredProps, {
    default: ['stats'],
    other: ['nested.todo'],
  })

  // All of them arrived.
  delete currentPage.initialDeferredProps
  assert.equal(applyBackdrop(currentPage, modalResponse()).deferredProps, undefined)
})

test('a page leaves out the deferred props of a modal that a partial visit closed', () => {
  const currentPage = {
    component: 'Posts/Index',
    url: '/posts',
    props: { posts: [], modal: null },
    initialDeferredProps: { default: ['stats', 'modal.props.history'] },
  }
  const page = applyBackdrop(currentPage, modalResponse())

  assert.deepEqual(page.deferredProps, { default: ['stats'] })
  assert.deepEqual(page.initialDeferredProps, { default: ['stats'] })
})

test('a modal closes to the page it opened over as that page is now', () => {
  const opened = applyBackdrop({ component: 'Posts/Index', url: '/posts?page=2', props: {} }, modalResponse())
  const reloaded = applyBackdrop(opened, partialResponse(), '/posts?page=2&search=ann')

  assert.equal(closeURL(opened.props.modal), '/posts')
  assert.equal(closeURL({ ...opened.props.modal, redirectURL: '/posts?page=2' }), 'https://app.test/posts?page=2')
  assert.equal(closeURL({ ...reloaded.props.modal, redirectURL: '/posts?page=2' }), 'https://app.test/posts?page=2&search=ann')
})

test('the deferred props of a modal are loaded again when coming back to it', () => {
  const currentPage = pageWithModal({ initialDeferredProps: { default: ['posts', 'modal.props.old'] } })
  const page = applyBackdrop(currentPage, modalResponse({ deferredProps: { default: ['modal.props.stats'] } }))
  const expected = { default: ['posts', 'modal.props.stats'] }

  assert.deepEqual(page.initialDeferredProps, expected)
  // Inertia takes them from the current page when the response is partial.
  assert.deepEqual(currentPage.initialDeferredProps, expected)
})

test('a partial reload does not request the deferred props of the page again', () => {
  const page = applyBackdrop(
    pageWithModal({ deferredProps: { default: ['notifications'] } }),
    partialResponse({ props: { notifications: [] } }),
  )

  assert.equal(page.deferredProps, undefined)
})

test('a partial reload keeps shared props that are excluded from modals', () => {
  const page = applyBackdrop(pageWithModal({ sharedProps: ['auth'] }), partialResponse({ sharedProps: ['errors'] }))

  assert.deepEqual(page.sharedProps, ['auth', 'errors'])
})

test('modals remember the URL of the page beneath them', () => {
  const list = { component: 'Posts/Index', url: '/posts?page=2', props: {} }
  const first = applyBackdrop(list, modalResponse())

  assert.equal(backdropURL(first), '/posts?page=2')
  assert.equal(backdropURL(applyBackdrop(first, modalResponse())), '/posts?page=2')
})

test('the server renders the last close URL beneath a modal that opened directly', () => {
  const page = (modal) => ({ url: '/posts/1', props: { modal } })

  assert.equal(backdropURL(page({ redirectURL: '/posts' })), '/posts')
  assert.equal(backdropURL(page({ redirectURL: '/posts/2', redirectStack: ['/posts'] })), '/posts')
})
