import { readStored, store } from './storage.js'
import { isSameURL } from './url.js'

const STORAGE_KEY = 'inertia-modal-entries'
const POPSTATE_TIMEOUT = 1000

// Browsers call the popstate listeners of the window in the order they were added.
// Adding this one while the module loads puts it ahead of Inertia's listener, which
// is added when the app mounts.
let onPopstate

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => onPopstate?.(event), true)
}

// Tells which pages are in the history of the browser (Navigation API).
const canReadHistory = () => Boolean(window.navigation?.currentEntry)

// The keys of the history entries that show a modal. Kept in the session storage, since history
// entries outlive a page refresh. Without it, only the entry right before the modal can be
// recognized.
const readModalEntries = () => readStored(STORAGE_KEY) ?? []

/**
 * Remember whether the current history entry shows a modal.
 */
export const trackEntry = (hasModal) => {
  if (!canReadHistory()) {
    return
  }

  const { key } = window.navigation.currentEntry
  const tracked = readModalEntries()

  if (tracked.includes(key) === hasModal) {
    return
  }

  const existing = window.navigation.entries().map((entry) => entry.key)
  const others = tracked.filter((other) => other !== key && existing.includes(other))

  store(STORAGE_KEY, hasModal ? [...others, key] : others)
}

/**
 * Find the history entry of the given URL beneath the current one, looking past
 * other modals only.
 */
const entryBeneath = (url) => {
  const { index } = window.navigation.currentEntry
  const entries = window.navigation.entries()
  const modalEntries = readModalEntries()

  for (let i = index - 1; i >= 0 && entries[i].sameDocument; i--) {
    if (isSameURL(entries[i].url, url)) {
      return entries[i]
    }

    if (!modalEntries.includes(entries[i].key)) {
      return
    }
  }
}

/**
 * Go back to an entry and let it show the page that is already on the screen,
 * instead of having Inertia restore the page it stored there before. When the
 * browser does not go back, the history is left as it is.
 */
const carryPageTo = async (entry) => {
  const { state } = window.history
  const url = window.location.href

  const popstate = new Promise((resolve) => {
    onPopstate = (event) => {
      event.stopImmediatePropagation()
      resolve()
    }
  })

  // Unlike `history.go()`, this never steps through the history of an iframe.
  const { committed, finished } = window.navigation.traverseTo(entry.key)

  finished.catch(() => {})

  // The popstate event may follow some time after the navigation is committed. Do not
  // wait for it forever, since Inertia handles no other response in the meantime.
  await Promise.race([
    popstate,
    committed.then(() => new Promise((resolve) => setTimeout(resolve, POPSTATE_TIMEOUT)), () => {}),
  ])

  onPopstate = undefined

  if (window.navigation.currentEntry.key === entry.key) {
    window.history.replaceState(state, '', url)
  }
}

let closing

/**
 * A promise for when the browser is back at the entry that a modal closes to, while the page
 * already shows.
 */
export const whileClosing = () => closing

/**
 * Extend the options of a visit that closes the modal, so that it also drops the
 * modal from the browser history. The visit takes the place of the modal, and then
 * moves to the history entry the modal was opened from, if it leads back there.
 *
 * `url` is where the visit goes, and `openedFrom` the URL of the entry beneath, which may
 * show the same page without the data that was loaded while the modal was open.
 */
export const dropModal = (url, options, openedFrom = url) => {
  if (options.replace === false || !canReadHistory()) {
    return options
  }

  const { key: modalKey, url: modalURL } = window.navigation.currentEntry
  const entry = entryBeneath(openedFrom)
  let page
  let isLeaving = false
  let returned

  const leaveModal = async () => {
    const { currentEntry } = window.navigation

    if (isSameURL(currentEntry.url, modalURL)) {
      return
    }

    if (entry && currentEntry.key === modalKey && isSameURL(currentEntry.url, url)) {
      await carryPageTo(entry)
    }

    // Inertia does not report visits that replace the current history entry, while
    // closing a modal does lead to another page.
    document.dispatchEvent(new CustomEvent('inertia:navigate', { detail: { page, type: 'visit' } }))
  }

  // Inertia waits for these callbacks before it handles another response.
  const afterLeaving = (callback) => async (result) => {
    isLeaving = true

    try {
      await leaveModal()

      return callback?.(result)
    } finally {
      returned?.()
    }
  }

  return {
    ...options,
    replace: true,
    onBeforeUpdate: (response) => {
      page = response
      closing = new Promise((resolve) => {
        returned = () => {
          closing = undefined
          resolve()
        }
      })

      return options.onBeforeUpdate?.(response)
    },
    onSuccess: afterLeaving(options.onSuccess),
    onError: afterLeaving(options.onError),
    onFinish: (visit) => {
      // The page did not show, unless another visit interrupted this one: it still leaves then.
      setTimeout(() => isLeaving || returned?.())

      return options.onFinish?.(visit)
    },
  }
}
