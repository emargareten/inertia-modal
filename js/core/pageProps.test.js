import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MERGE_INTENT_HEADER } from './modalHeaders.js'
import { urlOfBackdrop } from './pageProps.js'

const item = 'https://app.test/items/1'

/** Where a visit to the URL loads the props of the page behind the modal from. */
const loadedFrom = (backdropURL, currentURL) => (url, { headers = {}, ...page } = {}) => urlOfBackdrop(
  { url: new URL(url), only: ['items'], headers },
  { ...page, url: '/items/1', props: { _modal: { redirectURL: '/other', backdropURL } } },
  currentURL,
)

test('props of the page load from its URL, with the data of the visit', () => {
  const from = loadedFrom('/items?status=open&ids[]=1', `${item}?tab=a`)

  assert.equal(from(`${item}?tab=a`), 'https://app.test/items?status=open&ids[]=1')
  assert.equal(
    from(`${item}?tab=a&page=2&ids[]=3&ids[]=4`),
    'https://app.test/items?status=open&page=2&ids%5B%5D=3&ids%5B%5D=4',
  )
})

test('a visit that removes a parameter removes it from the URL of the page', () => {
  const from = (currentURL) => loadedFrom('/items?status=closed&sort=name', currentURL)(item)

  assert.equal(from(`${item}?status=closed`), 'https://app.test/items?sort=name')
  // These are parameters of the modal itself.
  assert.equal(from(`${item}?tab=a`), 'https://app.test/items?status=closed&sort=name')
  assert.equal(from(`${item}?sort=date`), 'https://app.test/items?status=closed&sort=name')
})

test('a page of a list loads when the URL of the modal has the same parameter', () => {
  const from = loadedFrom('/items', `${item}?page=2`)
  const scrollProps = { items: { pageName: 'page' } }

  assert.equal(from(`${item}?page=2`, { scrollProps }), 'https://app.test/items')
  assert.equal(from(`${item}?page=2`, { scrollProps, headers: { [MERGE_INTENT_HEADER]: 'append' } }), 'https://app.test/items?page=2')
})
