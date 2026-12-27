import { backdropURL } from './backdrop.js'
import { closeURLs, nextCloseURLs } from './closeURLs.js'
import { newKey } from './modalKey.js'
import { readStored, store } from './storage.js'
import { isSamePath, isSameURL, onThisOrigin } from './url.js'

const STORAGE_KEY = 'inertia-modal-open'
const NEXT_STORAGE_KEY = 'inertia-modal-next'

const isAtURL = (remembered) => Boolean(remembered) && isSameURL(remembered.url, window.location.href)

/**
 * What is behind the modal on the screen, or about to show there with `refreshPage(base: true)`.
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
    closeURLs: closeURLs(modal),
    ...behind(page),
  })
}

export const forgetModal = () => store(STORAGE_KEY, undefined)

/**
 * Remember the same for a modal that is about to open with a full page load, since the assets of
 * the app changed. The headers are the ones of the visit to it. The modal on the screen is still
 * remembered as well, since the browser stays there when the URL is a download.
 */
export const rememberNextModal = (page, location, headers) => {
  // Such as to log in at another site.
  if (new URL(location, window.location.href).host !== window.location.host) {
    return
  }

  const url = onThisOrigin(location)
  const urls = nextCloseURLs(page, url, headers)

  if (urls.length > 0) {
    store(NEXT_STORAGE_KEY, {
      url,
      closeURLs: urls,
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
 * Give the modal of the first page a key, and the URLs that it had before the browser loaded it in
 * full. Changes the page, so call this before the app mounts: a modal may close as soon as it does.
 */
export const restoreModal = (page) => {
  const remembered = takeRemembered()

  if (!page.props._modal?.direct || page.props._modal.key) {
    return
  }

  const modal = page.props._modal = { ...page.props._modal, key: newKey() }

  if (!remembered) {
    return
  }

  const { closeURLs: urls, backdropURL, openedOver, isOther } = remembered

  // This modal always shows its base page, while it did not open yet, or that page failed.
  if (modal.forceBase && modal.refreshPage && (isOther || !isSamePath(backdropURL, modal.baseUrl))) {
    return
  }

  page.props._modal = {
    ...modal,
    ...(!modal.forceBase && { closeURLs: urls }),
    backdropURL,
    openedOver,
  }
}
