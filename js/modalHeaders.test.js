import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLOSE_HEADER, modalHeaders } from './modalHeaders.js'

const list = 'https://app.test/items?status=open'
const item = 'https://app.test/items/1'
const task = 'https://app.test/tasks/5'

const returnHere = { 'X-Inertia-Modal-Return': 'true' }

const pageWith = (modal) => ({ url: '/', props: { modal } })

const visitTo = (url, options = {}) => ({
  url: new URL(url),
  method: 'get',
  async: false,
  headers: {},
  only: [],
  except: [],
  reset: [],
  preserveState: false,
  ...options,
})

const reloadOf = (url, options = {}) => visitTo(url, { async: true, preserveState: true, ...options })

/** The headers of a visit from a page with the modal, which is at the current URL. */
const headersFrom = (modal, currentURL, headers = {}) =>
  modalHeaders(visitTo(list, { headers }), pageWith(modal), currentURL)

const redirects = (headers) => [
  headers['X-Inertia-Modal-Redirect'],
  ...JSON.parse(headers['X-Inertia-Modal-Redirect-Stack'] ?? '[]'),
]

/** The modal that the server shows after opening it on top of another one. */
const openFrom = (modal, currentURL) => {
  const [redirectURL, ...redirectStack] = redirects(headersFrom(modal, currentURL, returnHere))

  return { redirectURL, redirectStack }
}

test('visits without an open modal send the URL of the page to close to', () => {
  assert.deepEqual(headersFrom(undefined, `${list}#row-3`, returnHere), {
    'X-Inertia-Modal-Redirect': list,
    ...returnHere,
  })
})

test('visits without an open modal can choose another URL to close to', () => {
  const headers = { 'X-Inertia-Modal-Redirect': item }

  assert.deepEqual(headersFrom(undefined, list, headers), headers)
})

test('visits from a modal send its URL and close URL', () => {
  assert.deepEqual(
    headersFrom({ key: 'a', redirectURL: list }, `${item}#notes`, { 'X-Inertia-Modal-Redirect': 'ignored' }),
    { 'X-Inertia-Modal-Key': 'a', 'X-Inertia-Modal-URL': item, 'X-Inertia-Modal-Redirect': list },
  )
})

test('close URLs are encoded, since headers only support a few characters', () => {
  const modal = { key: 'a', redirectURL: '/חיפוש?q=שלום', redirectStack: ['/日本'] }

  assert.deepEqual(redirects(headersFrom(modal, item)), [
    new URL('/חיפוש?q=שלום', item).href,
    new URL('/日本', item).href,
  ])
  assert.match(Object.values(headersFrom(modal, item)).join(''), /^[\x00-\x7F]*$/)
})

test('visits from a stacked modal keep the stack', () => {
  const modal = { key: 'b', redirectURL: item, redirectStack: [list] }

  assert.deepEqual(redirects(headersFrom(modal, task)), [item, list])
})

test('the return header stacks the current modal without changing the passed headers', () => {
  const headers = Object.freeze({ 'x-inertia-modal-return': 'true' })

  assert.deepEqual(redirects(headersFrom({ key: 'a', redirectURL: list }, `${item}#notes`, headers)), [item, list])
})

test('the return header can be turned off', () => {
  for (const value of ['false', false, undefined]) {
    const headers = { 'X-Inertia-Modal-Return': value }

    assert.deepEqual(redirects(headersFrom({ key: 'a', redirectURL: list }, item, headers)), [list])
  }
})

test('closing a stacked modal hands the close URL back to the modal beneath', () => {
  const modal = { key: 'b', redirectURL: item, redirectStack: [list] }

  assert.deepEqual(redirects(headersFrom(modal, task, { [CLOSE_HEADER]: 'true' })), [list])
})

test('modals that link to each other do not pile up', () => {
  let modal = { redirectURL: list }

  for (let i = 0; i < 50; i++) {
    modal = openFrom(modal, i % 2 ? task : item)
  }

  assert.deepEqual(modal, { redirectURL: task, redirectStack: [item, list] })
})

test('the stack is limited and keeps the page beneath every modal', () => {
  let modal = { redirectURL: list }

  for (let i = 0; i < 50; i++) {
    modal = openFrom(modal, `https://app.test/items/${i}`)
  }

  assert.equal(modal.redirectURL, 'https://app.test/items/49')
  assert.equal(modal.redirectStack.length, 19)
  assert.equal(modal.redirectStack.at(-1), list)
})

test('a modal shown at the URL of the page beneath is not stacked', () => {
  assert.deepEqual(openFrom({ redirectURL: list }, list), { redirectURL: list, redirectStack: [] })
})

test('only reloads of the modal ask to keep its state', () => {
  const keepsState = (visit) =>
    'X-Inertia-Modal-Reload' in modalHeaders(visit, pageWith({ key: 'a', redirectURL: list }), item)

  assert.equal(keepsState(reloadOf(item)), true)
  assert.equal(keepsState(reloadOf(`${item}?tab=tasks`)), true)
  assert.equal(keepsState(reloadOf(task)), false)
  assert.equal(keepsState(reloadOf(item, { method: 'post' })), false)
  assert.equal(keepsState(visitTo(item, { preserveState: true })), false)
})

test('partial visits send the URL of the page behind the modal, with the data of a reload', () => {
  const modal = { key: 'a', redirectURL: '/other', backdropURL: '/items?status=open&ids[]=1' }
  const backdrop = (visit) => modalHeaders(visit, pageWith(modal), `${item}?tab=a`)['X-Inertia-Modal-Backdrop']
  const only = ['items']

  assert.equal(backdrop(reloadOf(`${item}?tab=a`, { only })), 'https://app.test/items?status=open&ids[]=1')
  assert.equal(
    backdrop(reloadOf(`${item}?tab=a&page=2&ids[]=3&ids[]=4`, { only })),
    'https://app.test/items?status=open&page=2&ids%5B%5D=3&ids%5B%5D=4',
  )
  assert.equal(backdrop(visitTo(`${task}?tab=b`, { only })), 'https://app.test/items?status=open&ids[]=1')
  assert.ok(backdrop(reloadOf(item, { except: ['modal'] })))
  assert.ok(backdrop(reloadOf(item, { reset: ['items'] })))
  assert.equal(backdrop(reloadOf(item)), undefined)
})

test('partial visits that remove a parameter remove it from the page behind the modal', () => {
  const modal = { key: 'a', redirectURL: '/other', backdropURL: '/items?status=closed&sort=name' }
  const backdrop = (url, currentURL) =>
    modalHeaders(visitTo(url, { only: ['items'] }), pageWith(modal), currentURL)['X-Inertia-Modal-Backdrop']

  assert.equal(backdrop(item, `${item}?status=closed`), 'https://app.test/items?sort=name')
  // These are parameters of the modal itself.
  assert.equal(backdrop(item, `${item}?tab=a`), 'https://app.test/items?status=closed&sort=name')
  assert.equal(backdrop(item, `${item}?sort=date`), 'https://app.test/items?status=closed&sort=name')
})
