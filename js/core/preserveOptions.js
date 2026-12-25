import { backdropURL, isRedirectedDirectly, leftOutBy } from './backdrop.js'
import { isSameURL } from './url.js'

/**
 * Whether the page behind the modal stays on the screen, because a modal opens
 * over it or because the modal closes and leads back to it.
 */
const keepsCurrentPage = (page, current) => {
  const { _modal: modal } = page.props

  if (modal && leftOutBy(modal) === undefined) {
    return !isRedirectedDirectly(modal)
  }

  return Boolean(current?.props._modal)
    && page.component === current.component
    && isSameURL(page.url, backdropURL(current))
}

/**
 * Inertia carries the remembered state over whenever `preserveState` is set, before it asks
 * the function for the answer. Forget that state when the page starts from scratch after all.
 */
export const preserveStateWhen = (condition) => (page) => {
  const preserve = condition(page)

  if (!preserve) {
    delete page.rememberedState
  }

  return preserve
}

export const hasErrors = (page) => Object.keys(page.props.errors ?? {}).length > 0

/**
 * Keep the scroll position and state of the page behind a modal when a visit opens
 * or closes the modal. Other options than Inertia's default are left alone.
 *
 * `currentPage()` gives the page on the screen.
 */
export const preserveByDefault = (visit, currentPage) => {
  // Older versions of Inertia keep options that are undefined.
  const { preserveScroll = false, preserveState = false } = visit

  if (preserveScroll === false) {
    visit.preserveScroll = (page) => keepsCurrentPage(page, currentPage())
  }

  if (preserveState === false) {
    visit.preserveState = preserveStateWhen((page) => keepsCurrentPage(page, currentPage()))
  } else if (currentPage()?.props._modal && (preserveState === 'errors' || typeof preserveState === 'function')) {
    visit.preserveState = preserveStateWhen(preserveState === 'errors' ? hasErrors : preserveState)
  }
}

/**
 * Call back with the page that Inertia makes of the response to a visit. Its events do not
 * tell which visit a page is from, while it asks a visit whether that page keeps its state.
 */
export const whenAnswered = (visit, callback) => {
  const { preserveState } = visit

  visit.preserveState = (page) => {
    callback(page)

    if (typeof preserveState === 'function') {
      return preserveState(page)
    }

    return preserveState === 'errors' ? hasErrors(page) : preserveState
  }
}
