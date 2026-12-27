import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { afterAnimations } from './animations.js'

let running
let frames
let onStyle

const animation = (endTime = 200) => ({ playState: 'running', effect: { getComputedTiming: () => ({ endTime }) } })

class MutationObserver {
  constructor(callback) {
    onStyle = callback
  }

  observe() {}

  disconnect() {
    onStyle = undefined
  }
}

const nextFrame = () => new Promise((resolve) => setTimeout(resolve))

/** Tells how many frames it waited, while the callback runs before each of them. */
const framesUntilDone = async (onFrame = () => {}) => {
  let isDone = false

  frames = 0
  afterAnimations().then(() => {
    isDone = true
  })

  while (!isDone) {
    onFrame(frames)
    await nextFrame()
  }

  return frames
}

beforeEach(() => {
  running = []

  const requestAnimationFrame = (callback) => setTimeout(() => {
    frames++
    callback()
  })

  globalThis.window = { MutationObserver, requestAnimationFrame }
  globalThis.document = { getAnimations: () => running }
})

test('without an animation, it waits a few frames for one to start', async () => {
  assert.equal(await framesUntilDone(), 3)
})

test('it waits until an animation is done', async () => {
  const waited = await framesUntilDone((frame) => {
    running = frame >= 2 && frame < 10 ? [running[0] ?? animation()] : []
  })

  assert.ok(waited >= 10, waited)
})

test('it does not wait for an animation that already ran, or never ends', async () => {
  const before = animation()
  running = [before]

  assert.equal(await framesUntilDone(() => {
    running = [before, animation(Infinity)]
  }), 3)
})

test('it waits for an animation that was there before, but only runs now', async () => {
  for (const playState of ['paused', 'finished']) {
    const reused = { ...animation(), playState }
    running = [reused]

    const waited = await framesUntilDone((frame) => {
      reused.playState = frame >= 1 && frame < 10 ? 'running' : playState
    })

    assert.ok(waited >= 10, `${playState}: ${waited}`)
  }
})

test('it waits while a style keeps changing', async () => {
  const waited = await framesUntilDone((frame) => frame < 10 && onStyle?.([{ target: {} }]))

  assert.ok(waited >= 10, waited)
  assert.equal(onStyle, undefined)
})

test('it does not wait for a hidden element', async () => {
  assert.equal(await framesUntilDone(() => onStyle?.([{ target: { checkVisibility: () => false } }])), 3)
})

test('it gives up on a page that keeps animating', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)

  const waited = await framesUntilDone((frame) => {
    now = frame * 100
    onStyle?.([{ target: {} }])
  })

  assert.ok(waited >= 20 && waited < 30, waited)
})
