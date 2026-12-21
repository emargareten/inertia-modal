import { backdropURL, leftOutBy } from './backdrop.js'
import { isSameURL } from './url.js'

/**
 * Whether the page behind the modal stays on the screen, because a modal opens
 * over it or because the modal closes and leads back to it.
 */
const keepsCurrentPage = (page, current) => {
  const { modal } = page.props

  // A modal only has a backdrop URL when it is shown over the page on the screen.
  if (modal && leftOutBy(modal) === undefined) {
    return Boolean(modal.backdropURL)
  }

  return Boolean(current?.props.modal)
    && page.component === current.component
    && isSameURL(page.url, backdropURL(current))
}

/**
 * Keep the scroll position and state of the page behind a modal when a visit opens
 * or closes the modal. Other options than Inertia's default are left alone.
 *
 * `currentPage()` gives the page on the screen.
 */
export const preserveByDefault = (visit, currentPage) => {
  if (visit.preserveScroll === false) {
    visit.preserveScroll = (page) => keepsCurrentPage(page, currentPage())
  }

  if (visit.preserveState === false) {
    visit.preserveState = (page) => {
      const preserve = keepsCurrentPage(page, currentPage())

      // Inertia already carried the remembered state over, since it only checks
      // whether this option is set at that point.
      if (!preserve) {
        delete page.rememberedState
      }

      return preserve
    }
  }
}
