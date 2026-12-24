import assert from 'node:assert/strict'
import { test } from 'node:test'

// Apps import the package by its name, or from `vendor` through a path alias. Everything has
// to come from one file per framework, since the state of the modal lives there.
test('Vue and React have the same entries', async () => {
  for (const framework of ['vue', 'react']) {
    const entry = await import(`inertia-modal/${framework}`)
    const aliased = await import(`../${framework}.js`)

    assert.deepEqual(Object.keys(aliased), Object.keys(entry))
    assert.equal(aliased.useModal, entry.useModal)
  }
})
