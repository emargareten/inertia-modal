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
 * The URL as the browser can request it. The server may see another origin than the browser,
 * such as behind a proxy.
 */
export const onThisOrigin = (url) => {
  const { pathname, search } = new URL(url, window.location.href)

  return `${window.location.origin}${pathname}${search}`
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
