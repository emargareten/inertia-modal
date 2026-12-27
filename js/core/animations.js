// A dialog may take a few frames to start its animation, such as Vue's `<Transition>`.
const IDLE_FRAMES = 3

// For a page that keeps animating.
const TIMEOUT = 2000

const animations = () => document.getAnimations?.() ?? []

const isRunning = (animation) => animation.playState === 'running'
  && animation.effect?.getComputedTiming().endTime !== Infinity

// Inertia's progress bar is there but hidden while a modal animates out.
const isVisible = ({ target }) => target.checkVisibility?.() ?? true

// A tab in the background gets no frames.
const nextFrame = () => new Promise((resolve) => {
  const timeout = setTimeout(resolve, 100)

  window.requestAnimationFrame(() => {
    clearTimeout(timeout)
    resolve()
  })
})

/**
 * Wait until everything on the page that starts to animate from now on is done. An animation in
 * JavaScript changes the style of an element with every frame.
 */
export const afterAnimations = async () => {
  // A dialog may pause an animation, or keep it once it is done, and play it again to close.
  const before = new Set(animations().filter(isRunning))
  const until = performance.now() + TIMEOUT
  let isStyled = false

  const observer = window.MutationObserver && new window.MutationObserver((changes) => {
    isStyled ||= changes.some(isVisible)
  })

  observer?.observe(document, { attributeFilter: ['style'], subtree: true })

  for (let idle = 0; idle < IDLE_FRAMES && performance.now() < until;) {
    await nextFrame()

    const isAnimating = isStyled || animations().some((animation) => !before.has(animation) && isRunning(animation))

    idle = isAnimating ? 0 : idle + 1
    isStyled = false
  }

  observer?.disconnect()
}
