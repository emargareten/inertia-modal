import { leftOutBy, pageBehind, valueAt } from './backdrop.js'
import { BACKDROP_HEADER, CLOSE_HEADER, DIRECT_HEADER, HOLD_HEADER, KEEP_HEADER, VISIT_HEADER } from './modalHeaders.js'
import { newKey } from './modalKey.js'
import { rememberNextModal } from './rememberedModal.js'
import { readLazily } from './response.js'
import { isSamePath, onThisOrigin } from './url.js'

const LOCATION_HEADER = 'x-inertia-location'

const PART_OF_PAGE = Symbol('part of page')

/**
 * The URL that a part of the page behind the modal was loaded from, when the page is made of
 * a response with such a part.
 */
export const partLoadedFrom = (page) => page[PART_OF_PAGE]?.loadedFrom

/**
 * Take what the request for a part of the page behind the modal said about itself, when the
 * page is made of its response.
 */
export const takePartOfPage = (page) => {
  const part = page[PART_OF_PAGE]

  delete page[PART_OF_PAGE]

  return part
}

/**
 * When the assets of the app changed, the server asks to load the URL of the request in full. Have
 * the browser load the modal instead, since only the request went to the page behind it.
 */
export const stayAtModal = (response, url) => {
  const { headers } = response
  const location = headers[LOCATION_HEADER]

  if (location && isSamePath(location, url)) {
    headers[LOCATION_HEADER] = window.location.href
  }

  return response
}

/**
 * Whether the server asks to load the URL of a request in full since the assets of the app changed.
 * An app may also lead to any URL that way, such as after logging in. Only older versions of
 * inertia-laravel don't tell the new version of the assets. Laravel may write the parameters of the
 * URL in another way than the browser.
 */
const hasNewAssets = ({ headers }, { method, url }, page) => {
  const version = headers['x-inertia-version']

  return version
    ? version !== page?.version
    : method === 'get' && isSamePath(onThisOrigin(headers[LOCATION_HEADER]), url)
}

/**
 * Whether a request loads props that the page already has again, such as after a change.
 */
const loadsAgain = (headers, { props }) => {
  const names = headers['X-Inertia-Partial-Data']?.split(',')

  return !names || names.some((name) => valueAt(props, name) !== undefined)
}

/**
 * Have the requests for props of the page behind a modal go to the URL of that page. They hold
 * it in a header, with anything else to know about the request, which does not leave the browser.
 *
 * Only the request goes there. For Inertia, the visit and its response stay at the URL in the
 * address bar, the one of the modal. It then cancels the visit when the user leaves the modal,
 * and does not take the response for one that leaves the modal.
 *
 * `onResponse()` gets every response, before Inertia does, with the headers of its request and
 * the page that was on the screen then. `backdropLoader` loads the page behind a modal.
 */
export const sendToPages = ({ http, page: currentPage, backdropLoader, onResponse }) => {
  const client = http.getClient()

  // How many requests load props of the page behind the modal again.
  let reloads = 0

  const read = (data, part) => {
    const page = currentPage()
    const loadedFrom = leftOutBy(data?.props?._modal)

    // The server may redirect to another page, such as for logging in.
    if (loadedFrom === undefined || data.component !== page.component) {
      return data
    }

    // The page of the base URL took the place of the one that this is for, such as with another
    // filter. Inertia keeps the props that a response leaves out.
    if (page.props._modal && page.props._modal.openedOver !== part.openedOver) {
      return { component: data.component, props: {}, url: page.url, version: data.version }
    }

    // Inertia keeps the modal on the screen, like any prop that a response leaves out.
    delete data.props._modal

    return Object.assign(data, { url: page.url, [PART_OF_PAGE]: { ...part, loadedFrom } })
  }

  const receive = (response, part) => {
    const { data } = response

    // The page may still change until it is the turn of this response.
    return stayAtModal(readLazily(response, () => read(data, part)), part.url)
  }

  /**
   * Close a modal to the page behind it, which only comes from the server when it has to. That
   * also cancels the requests for props of the page, so those come along then.
   */
  const closeModal = async (config, keep) => {
    const isWholePage = !config.headers['X-Inertia-Partial-Component']

    return isWholePage && await backdropLoader.canCloseTo(config.url, keep)
      ? readLazily({ status: 200, headers: { 'x-inertia': 'true' } }, () => pageBehind(currentPage()))
      : client.request(config)
  }

  const send = async (config) => {
    const page = currentPage()
    const { [HOLD_HEADER]: hold = (answer) => answer, [KEEP_HEADER]: keep, ...headers } = config.headers ?? {}

    // Other requests of the app may go to another site, which may refuse a header it doesn't know.
    if (headers['X-Inertia']) {
      headers[VISIT_HEADER] = newKey()
    }

    if (config.method !== 'get') {
      backdropLoader.outdate()
    }

    const request = { ...config, headers }
    const response = await hold(headers[CLOSE_HEADER] ? closeModal(request, keep && reloads === 0) : client.request(request))

    // Older versions of Inertia still take the answer to a visit that was cancelled after it arrived.
    if (config.signal?.aborted) {
      return new Promise(() => {})
    }

    return onResponse(response, headers, page)
  }

  const request = async (config) => {
    const { [BACKDROP_HEADER]: part, ...headers } = config.headers ?? {}

    if (!part) {
      return send(config).catch((error) => {
        const page = currentPage()
        const { [LOCATION_HEADER]: location, [DIRECT_HEADER.toLowerCase()]: isDirect } = error.response?.headers ?? {}

        // Inertia is about to load this URL in full. It ignores the answer to a prefetch.
        if (location && !isDirect && headers['X-Inertia'] && headers.Purpose !== 'prefetch' && hasNewAssets(error.response, config, page)) {
          rememberNextModal(page, location, headers)
        }

        throw error
      })
    }

    const load = (url) => send({ ...config, url: onThisOrigin(url), headers: { ...headers, ...part.headers } })

    // This is for all of the page, and also takes the answers that Inertia counts as an error.
    if (part.load) {
      return part.load((url) => load(url).catch((error) => error.response ?? Promise.reject(error)))
    }

    const reloaded = loadsAgain(headers, currentPage()) ? 1 : 0

    reloads += reloaded

    try {
      return receive(await load(part.url), part)
    } catch (error) {
      if (error.response) {
        receive(error.response, part)
      }

      throw error
    } finally {
      reloads -= reloaded
    }
  }

  http.setClient(Object.assign(Object.create(client), { request }))
}
