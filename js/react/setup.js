import { http, router } from '@inertiajs/react'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'
import { currentPage, followPages, onModalChange, showsPage } from './page.js'

/**
 * Set up modals with the first page. Call this once, in the `setup` or `withApp` callback of
 * `createInertiaApp()`. Modals load like the pages of the app, unless they get a `resolve`
 * callback of their own.
 */
export const setupModal = ({ resolve, page } = {}) => {
  if (!page) {
    throw new Error('Inertia Modal requires the first page: pass page: props.initialPage.')
  }

  setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page))

  // A server sets up the app for every page it renders, but never visits one.
  if (typeof window === 'undefined') {
    return
  }

  // Inertia loads the deferred props of the first page before it reports the page, and
  // `<Modal>` may render later, such as when a lazy component makes React wait.
  showsPage(page)
  followVisits({ router, http, page: currentPage, onModalChange })
  followPages(router)
}
