import { http, router } from '@inertiajs/react'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'
import { currentPage, followPages, onModalChange, showsPage } from './page.js'

/**
 * Set up modals with the same component resolver that renders Inertia pages, and the first
 * page. Call this once, in the `setup` callback of `createInertiaApp()`, with
 * `page: props.initialPage`.
 */
export const setupModal = ({ resolve, page } = {}) => {
  if (typeof resolve !== 'function') {
    throw new Error('Inertia Modal requires a resolve option.')
  }

  if (!page) {
    throw new Error('Inertia Modal requires the first page: pass page: props.initialPage.')
  }

  setResolver(resolve)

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
