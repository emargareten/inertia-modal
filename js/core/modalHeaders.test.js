import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modalHeaders } from './modalHeaders.js'

const list = 'https://app.test/items?status=open'
const item = 'https://app.test/items/1'
const task = 'https://app.test/tasks/5'

const pageWith = (modal) => ({ url: '/', props: { _modal: modal } })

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

test('visits from a modal send its key and URL, without changing the passed headers', () => {
  const headers = Object.freeze({ accept: 'json' })

  assert.deepEqual(modalHeaders(visitTo(list, { headers }), pageWith({ key: 'a' }), `${item}#notes`), {
    accept: 'json',
    'X-Inertia-Modal-Key': 'a',
    'X-Inertia-Modal-URL': item,
  })
})

test('visits without an open modal send nothing about it', () => {
  assert.deepEqual(modalHeaders(visitTo(item), pageWith(undefined), list), {})

  // Before the app mounts.
  assert.deepEqual(modalHeaders(visitTo(item), undefined, list), {})
})

test('only reloads of the modal ask to keep its state', () => {
  const keepsState = (visit) =>
    'X-Inertia-Modal-Reload' in modalHeaders(visit, pageWith({ key: 'a' }), item)

  assert.equal(keepsState(reloadOf(item)), true)
  assert.equal(keepsState(reloadOf(`${item}?tab=tasks`)), true)
  assert.equal(keepsState(reloadOf(task)), false)
  assert.equal(keepsState(reloadOf(item, { method: 'post' })), false)
  assert.equal(keepsState(visitTo(item, { preserveState: true })), false)
})
