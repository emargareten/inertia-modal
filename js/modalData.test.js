import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modalData } from './modalData.js'

test('the path of a modal prop', () => {
  assert.equal(modalData('stats'), 'modal.props.stats')
  assert.equal(modalData('user.name'), 'modal.props.user.name')
})

test('the paths of several modal props', () => {
  assert.deepEqual(modalData(['stats', 'history']), ['modal.props.stats', 'modal.props.history'])
  assert.deepEqual(modalData([]), [])
})
