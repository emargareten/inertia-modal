import assert from 'node:assert/strict'
import { test } from 'node:test'
import { currentPage, rendersPage, showsPage } from './page.js'

test('a copy of the page that React renders keeps what Inertia added to the page', () => {
  const props = { errors: {} }
  const shown = { component: 'Items/Index', url: '/items', props, initialDeferredProps: { default: ['stats'] } }

  showsPage(shown)
  rendersPage({ component: 'Items/Index', url: '/items', props, flash: { message: 'Saved' } })

  assert.equal(currentPage(), shown)

  const next = { component: 'Items/Show', url: '/items/1', props: { errors: {} } }

  rendersPage(next)

  assert.equal(currentPage(), next)
})
