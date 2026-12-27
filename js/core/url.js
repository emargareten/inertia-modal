const comparable = (url) => {
  const { origin, pathname, searchParams } = new URL(url, window.location.href)

  searchParams.sort()

  return `${origin}${pathname}?${searchParams}`
}

/**
 * Compare two URLs regardless of their hash and the order of their parameters.
 */
export const isSameURL = (url, otherURL) => comparable(url) === comparable(otherURL)

/**
 * The path of a URL as Laravel routes it. A link may encode other characters than `route()` does,
 * such as the `@` of an email address, or end with a slash.
 */
const routePath = (url) => new URL(url, window.location.href).pathname
  .replace(/(%[\da-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded)
    } catch {
      return encoded
    }
  })
  .replace(/\/+$/, '')

/**
 * Whether two URLs of the app have the same path.
 */
export const isSamePath = (url, otherURL) => routePath(url) === routePath(otherURL)

/**
 * Give a URL that the server answered with the fragment of the URL that was requested, which the
 * server does not see. A redirect to another page leaves it behind.
 */
export const keepFragment = (url, requestedURL) => {
  const { hash } = new URL(requestedURL, window.location.href)

  return isSamePath(url, requestedURL) && !url.includes('#') ? `${url}${hash}` : url
}

/**
 * The URL as the browser can request it. The server may see another origin than the browser,
 * such as behind a proxy.
 */
export const onThisOrigin = (url) => {
  const { pathname, search } = new URL(url, window.location.href)

  return `${window.location.origin}${pathname}${search}`
}

/**
 * The URL as Inertia has it in `usePage().url`: without the origin.
 */
export const withoutOrigin = (url, base = window.location.href) => {
  const { pathname, search, hash } = new URL(url, base)

  return `${pathname}${search}${hash}`
}

/**
 * Whether two URLs have the same values for a parameter.
 */
export const hasSameValues = (url, otherURL, name) => {
  return JSON.stringify(url.searchParams.getAll(name)) === JSON.stringify(otherURL.searchParams.getAll(name))
}

/**
 * Give a URL the values that another URL has for a parameter.
 */
export const copyValues = (url, otherURL, name) => {
  url.searchParams.delete(name)
  otherURL.searchParams.getAll(name).forEach((value) => url.searchParams.append(name, value))
}
