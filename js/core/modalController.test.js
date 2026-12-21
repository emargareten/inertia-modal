import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createModalController } from './modalController.js'

/**
 * Records visits, and fires the `before` event for them unless `onBefore` would cancel them.
 */
const fakeRouter = ({ cancels = false } = {}) => {
  const listeners = {}

  return {
    visits: [],
    on(type, callback) {
      (listeners[type] ??= []).push(callback)

      return () => listeners[type].splice(listeners[type].indexOf(callback), 1)
    },
    visit(url, options) {
      this.visits.push({ url, options })

      if (!cancels) {
        listeners.before?.forEach((callback) => callback({ defaultPrevented: false }))
      }
    },
  }
}

const controllerFor = (page, router = fakeRouter()) => {
  const calls = []
  const controller = createModalController({
    router,
    modal: () => page.modal,
    render: (modal) => calls.push(['render', modal?.key ?? null]),
    show: (visible) => calls.push(['show', visible]),
    afterRender: (callback) => callback(),
  })

  return { controller, calls }
}

test('a modal is rendered, then shown', () => {
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show' } })

  controller.update()

  assert.deepEqual(calls, [['render', 'a'], ['show', true]])
})

test('a closed modal stays closed until another one opens', () => {
  const page = { modal: { key: 'a', component: 'Users/Show' } }
  const { controller, calls } = controllerFor(page)

  controller.update()
  controller.close()
  controller.update()

  page.modal = { key: 'b', component: 'Users/Edit' }
  controller.update()

  assert.deepEqual(calls, [['render', 'a'], ['show', true], ['show', false], ['render', 'b'], ['show', true]])
})

test('a page without a modal hides it', () => {
  const { controller, calls } = controllerFor({ modal: null })

  controller.update()

  assert.deepEqual(calls, [['show', false]])
})

test('closing visits the close URL and removes the modal', () => {
  const router = fakeRouter()
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', redirectURL: '/users' } }, router)

  controller.update()
  controller.redirect({ replace: false })

  assert.equal(router.visits.length, 1)
  assert.equal(router.visits[0].url, '/users')
  assert.equal(router.visits[0].options.headers['X-Inertia-Modal-Close'], 'true')
  assert.deepEqual(calls.at(-1), ['render', null])
})

test('a modal stays open when its closing visit is cancelled', () => {
  const router = fakeRouter({ cancels: true })
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', redirectURL: '/users' } }, router)

  controller.update()
  controller.redirect({ replace: false })

  assert.deepEqual(calls, [['render', 'a'], ['show', true], ['render', 'a'], ['show', true]])
})
