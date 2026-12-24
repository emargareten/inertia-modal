import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../testing/browser.js'
import { closeURL, closeURLs, nextCloseURLs } from './closeURLs.js'
import { CLOSE_HEADER } from './modalHeaders.js'

const list = 'https://app.test/items?status=open'
const item = 'https://app.test/items/1'
const task = 'https://app.test/tasks/5'
const comment = 'https://app.test/comments/9'

const returnHere = { 'X-Inertia-Modal-Return': 'true' }
const closing = { [CLOSE_HEADER]: 'true' }

const page = (url) => ({ url: url.replace('https://app.test', ''), props: {} })

/** The page with the modal at the URL over it. */
const modalAt = (url, urls) => ({ ...page(url), props: { _modal: { baseURL: '/base', closeURLs: urls } } })

/** Open modals after each other, and give the last one. */
const open = (urls, headers, from = page(list)) => urls
  .reduce((shown, url) => modalAt(url, nextCloseURLs(shown, url, headers)), from)

const urlsOf = ({ props }) => closeURLs(props._modal)

test('a modal closes to the page it was opened from, without its fragment', () => {
  assert.deepEqual(urlsOf(open([item], {}, page(`${list}#row-3`))), [list])
  assert.deepEqual(urlsOf(open([item], returnHere)), [list])
})

test('a modal that was opened directly closes to its base URL', () => {
  assert.deepEqual(closeURLs({ baseURL: '/items' }), ['/items'])
})

test('a modal opened from another modal closes to the page beneath both', () => {
  assert.deepEqual(urlsOf(open([item, task], {})), [list])
})

test('a modal opened with the return header closes to the previous one', () => {
  assert.deepEqual(urlsOf(open([item, task], returnHere)), [item, list])
  assert.deepEqual(urlsOf(open([item, task], { 'x-inertia-modal-return': true })), [item, list])

  // Also when it is further down the stack itself.
  assert.deepEqual(urlsOf(open([item, task, item], returnHere)), [task, item, list])
})

test('the return header can be turned off', () => {
  for (const value of ['false', false, undefined]) {
    assert.deepEqual(urlsOf(open([item, task], { 'X-Inertia-Modal-Return': value })), [list])
  }
})

test('a modal that loads again closes to the same URLs', () => {
  assert.deepEqual(nextCloseURLs(open([item, task, item], returnHere), item, {}), [task, item, list])
  assert.deepEqual(nextCloseURLs(modalAt(task, [item, list]), task, {}), [item, list])
})

test('a modal without the return header keeps the modals beneath the previous one', () => {
  assert.deepEqual(nextCloseURLs(modalAt(task, [item, list]), 'https://app.test/people', {}), [item, list])
})

test('modals that link to each other do not pile up', () => {
  const links = Array.from({ length: 50 }, (_, index) => index % 2 ? task : item)

  assert.deepEqual(urlsOf(open(links, returnHere)), [item, task, list])

  // Also when one of the links is written in another way.
  const [ann, encodedAnn] = ['https://app.test/users/ann@x.com', 'https://app.test/users/ann%40x.com']

  assert.deepEqual(urlsOf(open([encodedAnn, task, ann, task], returnHere)), [ann, task, list])
})

test('a modal shown at the URL of the page beneath is not stacked', () => {
  assert.deepEqual(nextCloseURLs(modalAt(list, [list]), item, returnHere), [list])
})

test('closing leads to the modal beneath, which closes to the ones beneath that', () => {
  assert.deepEqual(nextCloseURLs(modalAt(task, [item, list]), item, closing), [list])
  assert.deepEqual(nextCloseURLs(modalAt(comment, [task, item, list]), task, closing), [item, list])
})

test('a modal reached without closing the ones above does not close to itself', () => {
  assert.deepEqual(nextCloseURLs(modalAt(task, [item, list]), item, {}), [list])
  assert.deepEqual(nextCloseURLs(modalAt(comment, [task, item, list]), item, {}), [list])
})

test('a modal that is the page beneath every modal only has its base URL to close to', () => {
  assert.deepEqual(nextCloseURLs(modalAt(task, [item]), item, closing), [])
  assert.deepEqual(nextCloseURLs(modalAt(comment, [task, item]), item, {}), [])
  assert.deepEqual(closeURLs({ baseURL: '/items', closeURLs: [] }), ['/items'])

  // The URL of that page can redirect to a modal.
  assert.deepEqual(nextCloseURLs(modalAt(task, [list]), item, closing), [])

  // A modal can share the path of its page.
  assert.deepEqual(nextCloseURLs(page(list), 'https://app.test/items?edit=1', {}), [list])
})

test('a modal is recognized behind a proxy and by its parameters in another order', () => {
  const stacked = modalAt(task, [`${item}?a%5B%5D=x&b=1`, list])

  assert.deepEqual(nextCloseURLs(stacked, 'http://localhost/items/1?b=1&a[]=x', {}), [list])
})

test('a modal is recognized when its path is written in another way', () => {
  for (const path of ['/users/ann%40x.com', '/users/ann@x.com/']) {
    const stacked = modalAt(task, [`https://app.test${path}`, list])

    assert.deepEqual(nextCloseURLs(stacked, '/users/ann@x.com', {}), [list])
  }

  assert.deepEqual(nextCloseURLs(modalAt(task, ['https://app.test/files/%ff', list]), '/files/%ff', {}), [list])
})

test('a modal is recognized with other parameters', () => {
  assert.deepEqual(nextCloseURLs(modalAt(task, [item, list]), `${item}?tab=tasks`, {}), [list])
  assert.deepEqual(nextCloseURLs(modalAt(task, [`${item}?tab=tasks`, list]), item, {}), [list])

  const versions = [`${item}?version=1`, list]

  assert.deepEqual(nextCloseURLs(modalAt(task, versions), `${item}?version=2`, {}), versions)
})

test('a list or object in the parameters counts as a whole', () => {
  const compare = 'https://app.test/compare'
  const lists = [`${compare}?ids%5B0%5D=1&ids%5B1%5D=2`, list]
  const objects = [`${compare}?filter%5Btype%5D=a&filter%5Bstatus%5D=b`, list]

  assert.deepEqual(nextCloseURLs(modalAt(task, lists), `${compare}?ids%5B0%5D=1`, {}), lists)
  assert.deepEqual(nextCloseURLs(modalAt(task, lists), `${compare}?ids[]=1&ids[]=3`, {}), lists)
  assert.deepEqual(nextCloseURLs(modalAt(task, objects), `${compare}?filter%5Btype%5D=a`, {}), objects)

  assert.deepEqual(nextCloseURLs(modalAt(task, lists), `${compare}?ids[]=1&ids[]=2`, {}), [list])
  assert.deepEqual(nextCloseURLs(modalAt(task, lists), compare, {}), [list])

  // Every list has indexes of its own.
  const nested = [`${compare}?f%5Ba%5D%5B0%5D=1&f%5Bb%5D%5B0%5D=2&f%5Bb%5D%5B1%5D=3`, list]

  assert.deepEqual(nextCloseURLs(modalAt(task, nested), `${compare}?f[a][]=1&f[b][]=2&f[b][]=3`, {}), [list])
})

test('modals that share a path are told apart by their parameters', () => {
  const edit = `${item}?edit=1`

  assert.deepEqual(nextCloseURLs(modalAt(item, [list]), edit, returnHere), [item, list])
  assert.deepEqual(nextCloseURLs(modalAt(task, [edit, item, list]), edit, closing), [item, list])
  assert.deepEqual(nextCloseURLs(modalAt(edit, [item, list]), edit, {}), [item, list])
  assert.deepEqual(nextCloseURLs(modalAt(edit, [item, list]), item, {}), [list])
})

test('a modal closes to the page it opened over as that page is now', () => {
  const modal = { baseURL: '/base', closeURLs: [list], openedOver: '/items?status=open', backdropURL: '/items?status=done' }

  assert.equal(closeURL(modal), 'https://app.test/items?status=done')
  assert.equal(closeURL({ ...modal, closeURLs: [item, list] }), item)
  assert.equal(closeURL({ ...modal, baseURL: list, closeURLs: undefined, forceBase: true }), list)
})
