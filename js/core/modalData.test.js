import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modalData } from './modalData.js'

test('the path of a modal prop', () => {
  assert.equal(modalData('stats'), '_modal.props.stats')
  assert.equal(modalData('user.name'), '_modal.props.user.name')
})

test('the path of all modal props', () => {
  assert.equal(modalData(), '_modal.props')
})

test('the paths of several modal props', () => {
  assert.deepEqual(modalData(['stats', 'history']), ['_modal.props.stats', '_modal.props.history'])
  assert.deepEqual(modalData([]), [])
})
