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
 * The shared prop of a page that arrives behind a modal. The screen already has that prop from
 * the modal: `shared` now, and `before` when the page was requested.
 */
export const mergeShared = (value, shared, before) => addChanges(fillFrom(value, before), shared, before)
