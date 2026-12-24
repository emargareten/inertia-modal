import { closeURL, closeURLs } from './closeURLs.js'
import { CLOSE_HEADER } from './modalHeaders.js'
import { dropModal } from './modalHistory.js'

/**
 * Turn a plain `false` into a callback. Inertia also uses `false` when a visit does not have
 * the option, which is why visits that close a modal keep the page then.
 */
const explicitFalse = (options, name) => options[name] === false && { [name]: () => false }

/**
 * Decide when the modal of the page shows, apart from how a framework renders it. The
 * framework calls `update()` whenever the modal of the page changes.
 *
 * - `router`: Inertia's router, as the adapter of the framework exports it.
 * - `modal()`: the modal of the page.
 * - `render(modal)`: render the modal, or nothing for `null`.
 * - `show(visible)`: show or hide the modal that is rendered, such as with a transition.
 * - `afterRender(callback)`: run the callback once the framework rendered the modal.
 */
export const createModalController = ({ router, modal, render, show, afterRender }) => {
  let closedKey

  const isClosed = () => closedKey !== undefined && closedKey === modal()?.key

  const close = () => {
    closedKey = modal()?.key
    show(false)
  }

  const update = () => {
    const current = modal()

    if (!current?.component) {
      return close()
    }

    // A response may still change the props of a modal that is closing.
    if (isClosed()) {
      return
    }

    closedKey = undefined
    render(current)
    afterRender(() => show(Boolean(modal()) && !isClosed()))
  }

  /**
   * Open a modal again that could not be closed, if it is still there.
   */
  const reopen = (key) => {
    if (modal()?.key === key) {
      closedKey = undefined
      update()
    }
  }

  /**
   * Run the callback after the visit that interrupted another one.
   */
  const afterInterruption = (callback) => {
    const stopListening = router.on('finish', ({ detail: { visit } }) => {
      // Async visits, such as polling, do not interrupt others.
      if (!visit.async && !visit.interrupted) {
        stopListening()
        callback()
      }
    })
  }

  /**
   * Visit the close URL of the modal, or the page behind it when that was loaded with other
   * data while the modal was open, and drop the modal from the browser history,
   * so that going back does not open it again. Pass `replace: false` to keep it.
   *
   * The modal stays open when the visit is cancelled, and opens again when it fails.
   *
   * @param {import('@inertiajs/core').VisitOptions} options
   */
  const leave = (options = {}) => {
    const current = modal()

    if (!current) {
      return render(null)
    }

    const { key } = current
    const url = closeURL(current)
    let before
    const stopListening = router.on('before', (event) => {
      before = event
    })

    router.visit(url, dropModal(url, {
      ...options,
      ...explicitFalse(options, 'preserveState'),
      ...explicitFalse(options, 'preserveScroll'),
      headers: { ...options.headers, [CLOSE_HEADER]: 'true' },
      onFinish: (visit) => {
        visit.interrupted ? afterInterruption(() => reopen(key)) : reopen(key)

        return options.onFinish?.(visit)
      },
    }, closeURLs(current)[0]))

    stopListening()

    // Inertia fires no event when the `onBefore` callback cancels the visit.
    if (!before || before.defaultPrevented) {
      return reopen(key)
    }

    closedKey = key
    render(null)
  }

  return { update, close, leave }
}
