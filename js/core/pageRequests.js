import { leftOutBy } from './backdrop.js'
import { BACKDROP_HEADER, REDIRECT_HEADER } from './modalHeaders.js'
import { rememberNextModal } from './rememberedModal.js'
import { onThisOrigin } from './url.js'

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
 * Have the requests for props of the page behind a modal go to the URL of that page. They hold
 * it in a header, with anything else to know about the request, which does not leave the browser.
 *
 * Only the request goes there. For Inertia, the visit and its response stay at the URL in the
 * address bar, the one of the modal. It then cancels the visit when the user leaves the modal,
 * and does not take the response for one that leaves the modal.
 */
export const sendToPages = ({ http, page: currentPage }) => {
  const client = http.getClient()

  const receive = (response, part) => {
    const page = currentPage()
    const { data, headers } = response
    const location = headers[LOCATION_HEADER]
    const loadedFrom = leftOutBy(data?.props?.modal)

    // The assets of the app changed, so the server asks to load the URL of the request in full.
    if (location && new URL(location, window.location.href).pathname === new URL(part.url, window.location.href).pathname) {
      headers[LOCATION_HEADER] = window.location.href
    }

    // The server may redirect to another page, such as for logging in.
    if (loadedFrom !== undefined && data.component === page.component) {
      // Inertia keeps the modal on the screen, like any prop that a response leaves out.
      delete data.props.modal

      Object.assign(data, { url: page.url, [PART_OF_PAGE]: { ...part, loadedFrom } })
    }

    return response
  }

  const request = async (config) => {
    const { [BACKDROP_HEADER]: part, ...headers } = config.headers ?? {}

    if (!part) {
      return client.request(config).catch((error) => {
        const location = error.response?.headers[LOCATION_HEADER]

        // Inertia is about to load this URL in full. It ignores the answer to a prefetch.
        if (location && headers[REDIRECT_HEADER] && headers.Purpose !== 'prefetch') {
          rememberNextModal(currentPage(), location, headers)
        }

        throw error
      })
    }

    const send = (url) => client.request({ ...config, url: onThisOrigin(url), headers: { ...headers, ...part.headers } })

    // This is for all of the page, and also takes the answers that Inertia counts as an error.
    if (part.load) {
      return part.load((url) => send(url).catch((error) => error.response ?? Promise.reject(error)))
    }

    try {
      return receive(await send(part.url), part)
    } catch (error) {
      if (error.response) {
        receive(error.response, part)
      }

      throw error
    }
  }

  http.setClient(Object.assign(Object.create(client), { request }))
}
