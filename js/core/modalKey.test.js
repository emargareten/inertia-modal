import assert from 'node:assert/strict'
import { test } from 'node:test'
import { origin } from '../testing/browser.js'
import { giveKey, reloadsModal } from './modalKey.js'

const page = { url: '/tasks/5', props: { _modal: { key: 'current', component: 'Task' } } }

/** The modal of a response, after it got its key. */
const receive = (headers, { from = page, url = '/tasks/5', errors = {}, component = 'Task' } = {}) => {
  const answer = { url, props: { errors, _modal: { component, refreshPage: true } } }

  giveKey(answer, headers, from)

  return answer.props._modal
}

const keepsKey = (...options) => receive(...options).key === 'current'

test('every modal that opens gets its own key', () => {
  const keys = [receive({}), receive({}), receive({}, { from: null }), receive({}, { from: { url: '/', props: {} } })]
    .map(({ key }) => key)

  assert.equal(new Set(['current', undefined, ...keys]).size, 6)
  assert.equal(keepsKey({ 'X-Inertia-Partial-Data': '_modal' }), false)
})

test('the modal on the screen keeps its key', () => {
  const allBut = { 'X-Inertia-Partial-Except': '_modal.props.comments' }

  assert.equal(keepsKey({ 'X-Inertia-Modal-Reload': 'true' }), true)
  assert.equal(keepsKey({ 'X-Inertia-Modal-Reload': 'true', 'X-Inertia-Partial-Data': '_modal' }), true)
  assert.equal(keepsKey({}, { errors: { title: 'Required' } }), true)

  // Unless the visit led to another modal.
  assert.equal(keepsKey({ 'X-Inertia-Modal-Reload': 'true' }, { component: 'Project' }), false)
  assert.equal(keepsKey({}, { errors: { title: 'Required' }, component: 'Project' }), false)
  assert.equal(keepsKey(allBut), true)
  assert.equal(keepsKey(allBut, { url: '/tasks/5?tab=files' }), true)
  assert.equal(keepsKey(allBut, { url: '/tasks/6' }), false)
})

test('a part of a modal only gets a key when it is not for the modal on the screen', () => {
  const part = { 'X-Inertia-Partial-Data': 'items,_modal.props.comments' }

  assert.equal(receive(part).key, undefined)
  assert.ok(receive(part, { component: 'Project' }).key)
  assert.ok(receive(part, { from: null }).key)
})

test('only a modal that opens refreshes the page behind it', () => {
  assert.equal(receive({}).refreshPage, true)

  assert.equal(receive({ 'X-Inertia-Modal-Reload': 'true' }).refreshPage, undefined)
  assert.equal(receive({}, { errors: { title: 'Required' } }).refreshPage, undefined)
  assert.equal(receive({ 'X-Inertia-Partial-Data': '_modal' }).refreshPage, undefined)
})

test('only reloads of the modal ask to keep its state', () => {
  window.history.replaceState(null, '', '/tasks/5')

  const reloads = (path, options = {}, from = page) => reloadsModal({
    url: new URL(path, origin), method: 'get', async: true, preserveState: true, ...options,
  }, from)

  assert.equal(reloads('/tasks/5'), true)
  assert.equal(reloads('/tasks/5?tab=files'), true)
  assert.equal(reloads('/tasks/6'), false)
  assert.equal(reloads('/tasks/5', { method: 'post' }), false)
  assert.equal(reloads('/tasks/5', { async: false }), true)
  assert.equal(reloads('/tasks/5', { preserveState: () => true }), false)
  assert.equal(reloads('/tasks/5', {}, { url: '/tasks/5', props: {} }), false)
  assert.equal(reloads('/tasks/5', {}, null), false)
})
