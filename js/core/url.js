const comparable = (url) => {
  const { origin, pathname, searchParams } = new URL(url, window.location.href)

  searchParams.sort()

  return `${origin}${pathname}?${searchParams}`
}

/**
 * Compare two URLs regardless of their hash and the order of their parameters.
 */
export const isSameURL = (url, otherURL) => comparable(url) === comparable(otherURL)
