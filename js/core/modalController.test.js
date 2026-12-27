import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createModalController } from './modalController.js'

Object.assign(globalThis, { window: { requestAnimationFrame: setImmediate }, document: {} })

/** Wait until a modal that closed is removed. */
const removed = async () => {
  for (let frame = 0; frame < 10; frame++) {
    await new Promise(setImmediate)
  }
}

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

const controllerFor = (page, router = fakeRouter(), progress) => {
  const calls = []
  const controller = createModalController({
    router,
    progress,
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

test('a closed modal stays closed until another one opens', async () => {
  const page = { modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }
  const { controller, calls } = controllerFor(page)

  controller.update()
  controller.close()
  controller.update()

  page.modal = { key: 'b', component: 'Users/Edit' }
  controller.update()
  await removed()

  assert.deepEqual(calls, [['render', 'a'], ['show', true], ['show', false], ['render', 'b'], ['show', true]])
})

test('a page without a modal hides it', () => {
  const { controller, calls } = controllerFor({ modal: null })

  controller.update()

  assert.deepEqual(calls, [['show', false]])
})

test('closing visits the close URL and removes the modal', () => {
  const router = fakeRouter()
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }, router)

  controller.update()
  controller.leave({ replace: false })

  assert.equal(router.visits.length, 1)
  assert.equal(router.visits[0].url, '/users')
  assert.equal(router.visits[0].options.headers['X-Inertia-Modal-Close'], 'true')
  assert.deepEqual(calls.at(-1), ['render', null])
})

test('a modal stays open when its closing visit is cancelled', () => {
  const router = fakeRouter({ cancels: true })
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }, router)

  controller.update()
  controller.leave({ replace: false })

  assert.deepEqual(calls, [['render', 'a'], ['show', true], ['render', 'a'], ['show', true]])
})

test('close() visits the close URL at once, and removes the modal after it animated out', async () => {
  const router = fakeRouter()
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }, router)

  controller.update()
  controller.close()
  controller.close()

  assert.deepEqual(router.visits.map(({ url }) => url), ['/users'])
  assert.deepEqual(calls.at(-1), ['show', false])

  await removed()
  assert.deepEqual(calls.at(-1), ['render', null])
})

test('a modal does not hide when the visit of close() is cancelled', () => {
  const { controller, calls } = controllerFor({ modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }, fakeRouter({ cancels: true }))

  controller.update()
  controller.close()

  assert.deepEqual(calls, [['render', 'a'], ['show', true]])
})

test('the progress bar only shows when the page takes longer than the animation', async () => {
  const revealsFor = async (request) => {
    const router = fakeRouter()
    const reveals = []
    const { controller } = controllerFor({ modal: { key: 'a', component: 'Users/Show', baseUrl: '/users' } }, router, {
      reveal: (force) => reveals.push(force),
    })

    controller.update()
    controller.close()

    const { headers, showProgress } = router.visits[0].options
    const answer = headers['X-Inertia-Modal-Hold'](request)

    assert.equal(showProgress, false)
    await removed()
    assert.equal(await answer, 'answer')

    return reveals
  }

  assert.deepEqual(await revealsFor(Promise.resolve('answer')), [])
  assert.deepEqual(await revealsFor(new Promise((resolve) => setTimeout(resolve, 50, 'answer'))), [true])
})
