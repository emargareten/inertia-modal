import { router } from '@inertiajs/vue3'

let visits = []

/**
 * Remember a visit that prefetched a modal. Inertia finds the cached response by the
 * options of the visit, of which the callbacks are the ones of the prefetch itself.
 */
export const rememberPrefetched = ({ response, visit }) => {
  if ('x-inertia-modal' in response.headers) {
    visits.push(Object.fromEntries(Object.entries(visit).filter(([, value]) => typeof value !== 'function')))
  }
}

/**
 * Drop the prefetched modals when the page changes. They include the page they open
 * over, and would bring back its old props.
 */
export const flushModals = () => {
  for (const visit of visits) {
    router.flush(visit.url.href, visit)
  }

  visits = []
}
