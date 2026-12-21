import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

test('the core imports no framework', () => {
  const folder = new URL('./', import.meta.url)

  for (const file of readdirSync(folder).filter((name) => name.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(new URL(file, folder), 'utf8'), /from '(vue|react|@inertiajs\/[\w-]+)'/, file)
  }
})
