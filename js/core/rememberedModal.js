import { backdropURL } from './backdrop.js'
import { REDIRECT_HEADER, STACK_HEADER } from './modalHeaders.js'
import { readStored, store } from './storage.js'
import { isSamePath, isSameURL, onThisOrigin } from './url.js'

const STORAGE_KEY = 'inertia-modal-open'
const NEXT_STORAGE_KEY = 'inertia-modal-next'

const isAtURL = (remembered) => Boolean(remembered) && isSameURL(remembered.url, window.location.href)

/**
 * What is behind the modal on the screen, or about to show there with `forceBase()`.
 */
const behind = (page) => {
  const { refresh, openedOver } = page.props._modal ?? {}
  const url = refresh?.url ?? backdropURL(page)

  return { backdropURL: url, openedOver: refresh?.url ?? openedOver ?? url }
}

/**
 * Remember where the modal on the screen closes to and what is behind it, for when the browser
 * loads its URL again, such as with a refresh. The server then only knows its base URL.
 */
export const rememberModal = (page) => {
  const modal = page?.props._modal

  if (!modal?.component) {
    return forgetModal()
  }

  // The modal did open without a full page load, or again.
  if (isAtURL(readStored(NEXT_STORAGE_KEY))) {
    store(NEXT_STORAGE_KEY, undefined)
  }

  store(STORAGE_KEY, {
    url: window.location.href,
    redirects: [modal.redirectURL, ...modal.redirectStack ?? []],
    ...behind(page),
  })
}

export const forgetModal = () => store(STORAGE_KEY, undefined)

/**
 * Remember the same for a modal that is about to open with a full page load, since the assets of
 * the app changed. The request has the URLs that it would have closed to. The modal on the screen
 * is still remembered as well, since the browser stays there when the URL is a download.
 */
export const rememberNextModal = (page, location, headers) => {
  // Such as to log in at another site.
  if (new URL(location, window.location.href).host !== window.location.host) {
    return
  }

  const url = onThisOrigin(location)
  const redirects = [headers[REDIRECT_HEADER], ...JSON.parse(headers[STACK_HEADER] ?? '[]')]
  // A modal can lead to one of the modals beneath it, which only closes to the ones beneath that.
  const beneath = redirects.slice(redirects.findIndex((redirect) => isSameURL(redirect, url)) + 1)

  if (beneath.length > 0) {
    store(NEXT_STORAGE_KEY, {
      url,
      redirects: beneath,
      ...behind(page),
      // Otherwise the modal on the screen loads again.
      isOther: !page.props._modal || !isSameURL(url, page.url),
    })
  }
}

const takeRemembered = () => {
  const remembered = [NEXT_STORAGE_KEY, STORAGE_KEY].map(readStored).find(isAtURL)

  store(NEXT_STORAGE_KEY, undefined)

  return remembered
}

/**
 * Give the modal of the first page the URLs that it had before the browser loaded it in full.
 * Changes the page, so call this before the app mounts: a modal may close as soon as it does.
 */
export const restoreModal = (page) => {
  const remembered = takeRemembered()
  const { _modal: modal } = page.props

  if (!remembered || !modal?.direct || modal.backdropURL) {
    return
  }

  const { redirects: [redirectURL, ...redirectStack], backdropURL, openedOver, isOther } = remembered

  // This modal always shows its base page, while it did not open yet, or that page failed.
  if (modal.forceBase && modal.refreshBackdrop && (isOther || !isSamePath(backdropURL, modal.redirectURL))) {
    return
  }

  page.props._modal = {
    ...modal,
    // The server decides on the URL that a modal with `forceBase()` closes to.
    ...(!modal.forceBase && { redirectURL, ...(redirectStack.length > 0 && { redirectStack }) }),
    backdropURL,
    openedOver,
  }
}
