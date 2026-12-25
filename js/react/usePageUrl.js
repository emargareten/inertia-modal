import { usePage } from '@inertiajs/react'
import { useSyncExternalStore } from 'react'
import { pageURL, serverPageURL } from '../core/backdrop.js'

// The URL only changes with the page, which renders again then.
const subscribe = () => () => {}

/**
 * The URL of the page itself, also while a modal is open over it. `usePage().url` and the address
 * bar have the one of the modal then.
 */
export const usePageUrl = () => {
  const page = usePage()

  return useSyncExternalStore(subscribe, () => pageURL(page), () => serverPageURL(page))
}
