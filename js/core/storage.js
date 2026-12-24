/**
 * Read what was kept in the session storage, which outlives a full page load in the same tab.
 */
export const readStored = (key) => {
  try {
    return JSON.parse(window.sessionStorage.getItem(key)) ?? undefined
  } catch {
    return undefined
  }
}

/**
 * Keep a value in the session storage. Returns whether that worked, since the browser may not
 * allow it.
 */
export const store = (key, value) => {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value ?? null))

    return true
  } catch {
    return false
  }
}
