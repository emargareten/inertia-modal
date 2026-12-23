import { isSameURL, keepFragment } from './url.js'

// What Inertia remembers about the props of a page.
const PAGE_METADATA = ['scrollProps', 'deferredProps', 'sharedProps', 'onceProps', 'rescuedProps', 'liveProps']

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
const filterMetadata = (metadata, belongs) => {
  if (!metadata) {
    return metadata
  }

  if (Array.isArray(metadata)) {
    return metadata.filter(belongs)
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .map(([key, value]) => [key, Array.isArray(value) ? value.filter(belongs) : value])
      .filter(([key, value]) => Array.isArray(value) ? value.length > 0 : belongs(value.prop ?? key)),
  )
}

const withoutModalPaths = (metadata) => filterMetadata(metadata, (path) => !isModalPath(path))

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
  backdropURL: keepFragment(url, backdropURL(page)),
})

/**
 * What to load the page behind the modal from again, now that the response of a modal arrived:
 *
 * - `key`: tells this refresh apart from one that another modal asked for before.
 * - `url`: the base URL of a modal with `forceBase()`, when that is another page than the one on
 *   the screen.
 * - `shared`: the names of the props that came with the modal, which may have data that was
 *   flashed to the session for only that response.
 */
const refreshFor = (page, { modal, ...shared }) => {
  const refresh = modal?.refreshBackdrop
    ? { key: modal.key, url: modal.forceBase && !isSameURL(modal.redirectURL, backdropURL(page)) ? modal.redirectURL : undefined }
    : page.props.modal?.refresh

  return refresh && { ...refresh, shared: [...new Set([...refresh.shared ?? [], ...Object.keys(shared)])] }
}

/**
 * Turn the response of a modal into the page on the screen with the modal over it.
 * Changes and returns the response.
 */
export const applyBackdrop = (currentPage, response) => {
  const { modal } = response.props
  const currentModal = currentPage.props.modal
  const opensOtherModal = isOtherModal(currentModal, modal)
  const refresh = refreshFor(currentPage, response.props)

  // The props of another modal replace those of the current one.
  if (opensOtherModal) {
    for (const key of MERGE_METADATA) {
      response[key] = withoutModalPaths(response[key])
    }
  }

  if (modal || currentModal) {
    const { refreshBackdrop, ...shown } = modal ?? currentModal

    response.props.modal = {
      ...shown,
      ...(refresh && { refresh }),
      backdropURL: backdropURL(currentPage),
      openedOver: currentModal?.openedOver ?? backdropURL(currentPage),
    }
  }

  // The page behind the modal still has to arrive, and shows the flash data once it is there.
  if (currentModal?.direct || refresh?.url) {
    Object.assign(response.props.modal, {
      ...(currentModal?.direct && { direct: true }),
      flash: { ...currentModal?.flash, ...response.flash },
    })
    response.flash = {}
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

const isEmpty = (value) => (value ?? '') === '' || (typeof value === 'object' && Object.keys(value).length === 0)
const isObject = (value) => typeof value === 'object' && !Array.isArray(value)

// What tells apart whom or what a value is about, such as the user in `auth.user`.
const IDENTIFIERS = ['id', 'email']

/**
 * Whether two objects are about something else, such as another user. Further down, only an
 * identifier tells: other values may differ by page, such as the name of the route, next to data
 * that was flashed.
 */
const isOther = (value, other, isNested = false) => Object.keys(value).some((name) => {
  const [item, otherItem] = [value[name], other[name]]

  if (isEmpty(item) || isEmpty(otherItem) || Array.isArray(item)) {
    return false
  }

  return isObject(item) && isObject(otherItem)
    ? isOther(item, otherItem, true)
    : item !== otherItem && (!isNested || IDENTIFIERS.includes(name))
})

/**
 * Fill what a shared prop of the page is missing with what the modal has, which may be data that
 * was flashed to the session for only one response. Anything that the page has itself stays, also
 * as a whole when it is about something else, such as another user.
 */
const fillFrom = (value, shared) => {
  if (isEmpty(value)) {
    return value === undefined || !isEmpty(shared) ? shared : value
  }

  if (isEmpty(shared) || !isObject(value) || !isObject(shared) || isOther(value, shared)) {
    return value
  }

  const names = new Set([...Object.keys(shared), ...Object.keys(value)])

  return Object.fromEntries([...names].map((name) => [name, fillFrom(value[name], shared[name])]))
}

const isSame = (value, other) => value === other || (
  [value, other].every((item) => typeof item === 'object' && item !== null)
  && Array.isArray(value) === Array.isArray(other)
  && Object.keys(value).length === Object.keys(other).length
  && Object.keys(value).every((name) => name in other && isSame(value[name], other[name]))
)

/**
 * Give the shared prop of a page what changed while that page was on its way, such as by a form
 * in the modal, since that is newer.
 */
const addChanges = (value, shared, before) => {
  if (isSame(shared, before)) {
    return value
  }

  if (![value, shared, before].every((item) => !isEmpty(item) && isObject(item))) {
    return shared
  }

  const names = new Set([...Object.keys(shared), ...Object.keys(value)])

  return Object.fromEntries([...names]
    .map((name) => [name, addChanges(value[name], shared[name], before[name])])
    .filter(([, changed]) => changed !== undefined))
}

/**
 * The page on the screen without the page behind its modal, which loads again, as if the modal
 * was opened directly. What came with the modal stays, such as shared props with flashed data.
 */
export const withoutBackdrop = (page) => {
  const { modal } = page.props
  const { url, shared } = modal.refresh
  const belongs = (path) => isModalPath(path) || shared.includes(path.split('.')[0])
  const metadata = [...PAGE_METADATA, 'initialDeferredProps'].map((key) => [key, filterMetadata(page[key], belongs)])

  return {
    ...page,
    ...Object.fromEntries(metadata),
    props: {
      ...Object.fromEntries(Object.entries(page.props).filter(([name]) => shared.includes(name))),
      // Flash data on the screen stays there when the same page loads again.
      modal: url ? modal : { ...modal, flash: page.flash },
    },
  }
}

/**
 * Add the page behind the modal to a page that only has the modal, which was opened directly.
 * Changes and returns the response with the page, which was loaded from the URL. The props are
 * the ones that were on the screen when it was requested.
 */
export const addPage = (page, response, loadedFrom, propsBefore) => {
  const { direct, refresh, refreshBackdrop, flash, ...modal } = page.props.modal

  // Anything but the shared props is something that the app changed while there was no page yet,
  // such as with `router.replaceProp()`.
  const names = page.sharedProps?.map((name) => name.split('.')[0]) ?? Object.keys(page.props)
  const shared = names
    .filter((name) => page.props[name] !== undefined)
    .map((name) => [name, addChanges(fillFrom(response.props[name], propsBefore[name]), page.props[name], propsBefore[name])])

  response.props = {
    ...response.props,
    ...Object.fromEntries(shared),
    modal: {
      openedOver: backdropURL(page),
      ...modal,
      ...(refresh?.url && { openedOver: refresh.url }),
      backdropURL: keepFragment(response.url, loadedFrom),
      openedAs: page.component,
    },
  }
  response.flash = { ...flash, ...response.flash }

  // The modal is already loading its own deferred props.
  const { deferredProps, onceProps } = response

  for (const key of PAGE_METADATA) {
    response[key] = mergeMetadata(response[key], page[key])
  }

  response.deferredProps = missingDeferredProps({ ...response, deferredProps, initialDeferredProps: undefined })
  response.initialDeferredProps = mergeMetadata(deferredProps, page.initialDeferredProps ?? page.deferredProps)

  // The server leaves out a prop that the modal already has under the same key. Inertia then
  // copies its value to where the page has it.
  response.onceProps = mergeMetadata(page.onceProps, onceProps)

  // The history entry still has the data of the modal in it.
  response.encryptHistory ||= page.encryptHistory

  // The page has the URL of the modal.
  response.url = page.url

  return response
}
