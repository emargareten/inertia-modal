import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetModal, loadModal, setResolver } from './resolver.js'

test('a modal that crashes while the next one loads does not make the next one load again', async () => {
  const loads = []
  const crashed = { key: 'first', component: 'Items/Show' }
  const next = { key: 'second', component: 'Items/Edit' }

  setResolver((name) => {
    loads.push(name)

    return { name }
  })

  await loadModal(crashed).promise
  await loadModal(next).promise
  forgetModal(crashed)

  assert.deepEqual(loadModal(next).component, { name: 'Items/Edit' })
  assert.deepEqual(loads, ['Items/Show', 'Items/Edit'])

  forgetModal(next)
  loadModal(next)

  assert.deepEqual(loads, ['Items/Show', 'Items/Edit', 'Items/Edit'])
})
