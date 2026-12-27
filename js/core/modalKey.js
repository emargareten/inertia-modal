import { RELOAD_HEADER } from './modalHeaders.js'
import { hasErrors } from './preserveOptions.js'
import { isSamePath } from './url.js'

// The history of the browser keeps the keys, which may come from an earlier page load.
export const newKey = () => `${Date.now()}-${Math.random()}`

/**
 * Whether the visit loads the modal again, like `router.reload()` and polling do, or a search in
 * the modal with `preserveState: true`. As with any page, the modal then keeps its state, such as
 * the input of a form.
 */
export const reloadsModal = (visit, page) => Boolean(page?.props._modal)
  && visit.method === 'get'
  && visit.preserveState === true
  && visit.url.pathname === window.location.pathname

/**
 * Give the modal of a response its key, which tells modals apart. A new modal gets a new one, so
 * it does not take over the state of the previous one. The modal on the screen keeps its key when
 * it loads again, and when the response has validation errors: its form must stay mounted to
 * receive Inertia's `onError` callback. Only a part of it gets no key.
 *
 * The headers are the ones of the request, and the page is the one that was on the screen then.
 */
export const giveKey = ({ url, props }, headers, page) => {
  const { _modal: modal } = props

  if (!modal) {
    return
  }

  const current = page?.props._modal
  const isSame = modal.component === current?.component
  const { 'X-Inertia-Partial-Data': only, 'X-Inertia-Partial-Except': except } = headers

  // Inertia adds this to the modal on the screen.
  if (isSame && only && !only.split(',').includes('_modal')) {
    return
  }

  const isCurrent = isSame && (
    headers[RELOAD_HEADER]
    || hasErrors({ props })
    // Asks for all but a part of the modal, and did not lead to another one.
    || (!only && except && isSamePath(url, page.url))
  )

  modal.key = isCurrent ? current.key : newKey()

  // Only a modal that opens as a whole has the page behind it load again.
  if (isCurrent || only || except) {
    delete modal.refreshPage
  }
}
