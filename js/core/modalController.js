import { afterAnimations } from './animations.js'
import { closeURL, closeURLs } from './closeURLs.js'
import { CLOSE_HEADER, HOLD_HEADER, KEEP_HEADER } from './modalHeaders.js'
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
 * - `router` and `progress`: Inertia's router and progress bar, as the adapter of the framework
 *   exports them.
 * - `modal()`: the modal of the page.
 * - `render(modal)`: render the modal, or nothing for `null`.
 * - `show(visible)`: show or hide the modal that is rendered, such as with a transition.
 * - `afterRender(callback)`: run the callback once the framework rendered the modal.
 */
export const createModalController = ({ router, progress, modal, render, show, afterRender }) => {
  let closedKey
  let isRendered = false

  // Removes the modal that is animating out.
  let finishHiding

  // Cancels the visit that `close()` started.
  let cancelClosing

  // Whether a visit is on its way that sends something, such as a form.
  let isSending = false

  for (const [event, started] of [['start', true], ['finish', false]]) {
    router.on(event, ({ detail: { visit } }) => {
      if (!visit.async) {
        isSending = started && visit.method !== 'get'
      }
    })
  }

  const isClosed = () => closedKey !== undefined && closedKey === modal()?.key

  const remove = () => {
    isRendered = false
    finishHiding = undefined
    render(null)
  }

  /**
   * Hide the modal, and remove it once it has animated out.
   */
  const hide = () => {
    if (!isRendered || finishHiding) {
      return show(false)
    }

    const hidden = new Promise((resolve) => {
      const finish = finishHiding = () => {
        if (finishHiding === finish) {
          remove()
        }

        resolve()
      }

      afterAnimations().then(finish)
    })

    show(false)

    return hidden
  }

  const update = () => {
    const current = modal()

    if (!current?.component) {
      // The user may go back to a modal that stayed in the browser history.
      closedKey = undefined

      return hide()
    }

    // A response may still change the props of a modal that is closing.
    if (isClosed()) {
      return
    }

    closedKey = undefined
    finishHiding = undefined
    isRendered = true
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
   * Run the callback after the visit that is on its way, or the one that interrupts it.
   */
  const afterVisit = (callback) => {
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
   * data while the modal was open, and drop the modal from the browser history.
   *
   * Tells whether the visit started. The modal opens again when it fails.
   */
  const visitPageBehind = (current, options) => {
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
        visit.interrupted ? afterVisit(() => reopen(key)) : reopen(key)

        return options.onFinish?.(visit)
      },
    }, closeURLs(current)[0]))

    stopListening()

    // Inertia fires no event when the `onBefore` callback cancels the visit.
    if (!before || before.defaultPrevented) {
      return false
    }

    closedKey = key

    return true
  }

  /**
   * Hold back the answer to a request until the modal is hidden. The progress bar of Inertia only
   * shows when the answer takes longer than that.
   */
  const holdAnswer = async (request, hidden, showProgress = true) => {
    let isAnswered = false
    const answered = () => {
      isAnswered = true
    }

    request.then(answered, answered)

    // The modal hides right after the visit started.
    await null
    await hidden()

    if (!isAnswered && showProgress) {
      progress.reveal(true)
    }

    return request
  }

  /**
   * Close the modal. The page behind it loads while the modal animates out, and shows after that.
   *
   * The modal stays open when the visit is cancelled, and opens again when it fails.
   *
   * With `refresh: false`, the page shows as it is when it can, without loading again. This is
   * often a callback, such as `onSuccess: close`, so it may also get anything else.
   *
   * @param {{ refresh?: boolean, visitOptions?: import('@inertiajs/core').VisitOptions }} options
   */
  const close = (options) => {
    const { refresh = true, visitOptions = {} } = options ?? {}
    const current = modal()

    if (!current || isClosed()) {
      return
    }

    let hidden

    const visit = () => visitPageBehind(modal(), {
      ...visitOptions,
      // These are for the refresh, and would have the page load even without one.
      ...(!refresh && { only: [], except: [], reset: [] }),
      headers: {
        ...visitOptions.headers,
        [HOLD_HEADER]: (request) => holdAnswer(request, () => hidden, visitOptions.showProgress),
        ...(!refresh && { [KEEP_HEADER]: true }),
      },
      showProgress: false,
      onCancelToken: (token) => {
        cancelClosing = token.cancel
        visitOptions.onCancelToken?.(token)
      },
    })

    // Let a request go through that the modal just sent, such as to delete something.
    if (isSending) {
      closedKey = current.key
      hidden = hide()
      afterVisit(() => isClosed() && closedKey === current.key && (visit() || reopen(current.key)))
    } else if (visit()) {
      hidden = hide()
    }
  }

  /**
   * Close the modal without waiting until it has animated out. With options, this takes over from
   * a `close()` before it. Pass `replace: false` to keep the modal in the browser history.
   *
   * @param {import('@inertiajs/core').VisitOptions} options
   */
  const leave = (options = {}) => {
    const current = modal()

    if (!current) {
      return remove()
    }

    if (isClosed()) {
      if (!Object.keys(options).length) {
        return finishHiding?.()
      }

      cancelClosing?.()
    }

    visitPageBehind(current, options) ? remove() : reopen(current.key)
  }

  return { update, close, leave }
}
