import { isSameURL } from './url.js'

// What Inertia remembers about the props of a page.
const PAGE_METADATA = ['scrollProps', 'deferredProps', 'sharedProps', 'onceProps', 'rescuedProps']

// What tells Inertia to merge the props of a partial response into those on the screen.
const MERGE_METADATA = ['mergeProps', 'prependProps', 'deepMergeProps', 'matchPropsOn']

/**
 * Whether the path of a prop is the modal or something in it.
 */
export const isModalPath = (path) => typeof path === 'string' && (path === 'modal' || path.startsWith('modal.'))

/**
 * Metadata is a list of prop paths, or an object with such lists or with details
 * about a prop. The path of the prop is then the key or the `prop` of the details.
 */
const withoutModalPaths = (metadata) => {
  if (!metadata) {
    return metadata
  }

  if (Array.isArray(metadata)) {
    return metadata.filter((path) => !isModalPath(path))
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([key, value]) => !isModalPath(key) && !isModalPath(value.prop))
      .map(([key, value]) => [key, Array.isArray(value) ? withoutModalPaths(value) : value])
      .filter(([, value]) => value.length !== 0),
  )
}

const mergeMetadata = (current, incoming) => {
  if (!current || !incoming) {
    return incoming ?? current
  }

  if (Array.isArray(incoming)) {
    return [...new Set([...current, ...incoming])]
  }

  const merged = { ...current }

  for (const [key, value] of Object.entries(incoming)) {
    merged[key] = Array.isArray(value) ? mergeMetadata(current[key], value) : value
  }

  return merged
}

export const valueAt = (props, path) => path.split('.').reduce((value, key) => value?.[key], props)

/**
 * The deferred props of the page that did not arrive. Inertia drops the deferred props of
 * a page once a part of them has loaded, and cancels the requests for the rest when a modal
 * opens, so take them from the ones that the page had at first.
 */
const missingDeferredProps = (page) => {
  const groups = Object.entries(page.initialDeferredProps ?? page.deferredProps ?? {})
    .map(([group, paths]) => [group, paths.filter((path) => valueAt(page.props, path) === undefined
      && !page.rescuedProps?.includes(path))])
    .filter(([, paths]) => paths.length > 0)

  return groups.length > 0 ? Object.fromEntries(groups) : undefined
}

// Modals that replace another one, by their key, until their response is on the screen.
const newModals = new Map()

/**
 * Get the new modal that the page should have. Inertia merges the modal of a response into
 * the one on the screen when the visit asks for a part of the modal, such as with
 * `except: ['modal.props.history']`, which would mix up the props of both.
 */
export const takeNewModal = (modal) => {
  const newModal = newModals.get(modal?.key)

  newModals.delete(modal?.key)

  return newModal
}

/**
 * Forget the new modals of responses that were never put on the screen.
 */
export const forgetNewModals = () => newModals.clear()

const LEFT_OUT = Symbol('left out')

/**
 * Stands in for the modal in a response for another page while a modal is open. Inertia
 * keeps the props that a partial response leaves out, so it would keep the modal otherwise.
 * It remembers the URL of that page, which Inertia replaces when the visit keeps the URL.
 *
 * This is an array, since Inertia merges an object into the modal on the screen when the
 * visit asks for a part of the modal, such as with `except: ['modal.props.history']`.
 */
export const leaveOutModal = (url) => Object.assign([], { [LEFT_OUT]: url })

/**
 * The URL of the page that left out the modal, when the value stands in for a modal.
 */
export const leftOutBy = (modal) => modal?.[LEFT_OUT]

/**
 * The key changes with every modal, except when a response has validation errors or
 * leaves the key out. The component then tells whether it is still the same modal,
 * unless the response leaves it out as well.
 */
const isOtherModal = (current, modal) => Boolean(current && modal) && (
  (modal.key ?? current.key) !== current.key
  || (modal.component ?? current.component) !== current.component
)

/**
 * The URL of the page on the screen, not counting the modal over it. The server
 * renders the last close URL as the backdrop when the modal did not open over a
 * page that was already on the screen.
 */
export const backdropURL = ({ url, props: { modal } }) => modal
  ? modal.backdropURL ?? modal.redirectStack?.at(-1) ?? modal.redirectURL
  : url

/**
 * The URL that the modal closes to. A modal that closes to the page it opened over closes
 * to that page as it is now, which may have been loaded with other data while the modal
 * was open, such as a filter. Other close URLs, such as a previous modal or the base URL of
 * `forceBase()`, stay as they are.
 */
export const closeURL = ({ redirectURL, backdropURL: onScreen, openedOver, forceBase }) => {
  return redirectURL && onScreen && openedOver && !forceBase && isSameURL(redirectURL, openedOver)
    ? new URL(onScreen, window.location.href).href
    : redirectURL
}

/**
 * The modal of the page, after the page behind it was loaded from another URL, such as with a
 * filter.
 */
export const moveBackdrop = (page, url) => ({
  // Where the first of the modals opened, to tell whether the page behind it changed.
  openedOver: backdropURL(page),
  ...page.props.modal,
  backdropURL: url,
})

/**
 * Turn the response of a modal into the page on the screen with the modal over it.
 * Changes and returns the response.
 */
export const applyBackdrop = (currentPage, response) => {
  const { modal } = response.props
  const currentModal = currentPage.props.modal
  const opensOtherModal = isOtherModal(currentModal, modal)

  // The props of another modal replace those of the current one.
  if (opensOtherModal) {
    for (const key of MERGE_METADATA) {
      response[key] = withoutModalPaths(response[key])
    }
  }

  if (modal || currentModal) {
    response.props.modal = {
      ...(modal ?? currentModal),
      backdropURL: backdropURL(currentPage),
      openedOver: currentModal?.openedOver ?? backdropURL(currentPage),
    }
  }

  if (opensOtherModal && modal.key) {
    newModals.set(modal.key, response.props.modal)
  }

  // The page may still list props of a modal that was closed by a partial visit.
  const replacesModal = opensOtherModal || !currentModal

  // Inertia merges a partial response into the page on the screen by itself, except
  // for the shared props, which may be excluded from the responses of modals.
  if (!modal?.key) {
    response.sharedProps = mergeMetadata(currentPage.sharedProps, response.sharedProps)

    // Going to another URL cancels the requests for deferred props of the page, which the
    // response of a modal that opens with only some of its props does not bring back.
    if (replacesModal) {
      response.deferredProps = mergeMetadata(withoutModalPaths(missingDeferredProps(currentPage)), response.deferredProps)
    }

    return response
  }

  const currentMetadata = (key) => {
    const metadata = key === 'deferredProps' ? missingDeferredProps(currentPage) : currentPage[key]

    return replacesModal ? withoutModalPaths(metadata) : metadata
  }

  response.component = currentPage.component
  response.props = { ...currentPage.props, ...response.props }

  for (const key of PAGE_METADATA) {
    response[key] = mergeMetadata(currentMetadata(key), response[key])
  }

  // Inertia uses these to load the deferred props again when the user comes back to
  // a history entry. It takes them from the page on the screen when the response is
  // partial, such as with `only: ['modal']`, so add those of the modal there as well.
  if (currentPage.initialDeferredProps) {
    response.initialDeferredProps = mergeMetadata(currentMetadata('initialDeferredProps'), response.deferredProps)
    currentPage.initialDeferredProps = response.initialDeferredProps
  }

  return response
}
