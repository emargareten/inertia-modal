const reviveBigInteger = (key, value) => typeof value?.$bigint === 'string' ? BigInt(value.$bigint) : value

/**
 * Parse the page in a response like Inertia does. The oldest versions that this package supports
 * do not export a parser. With `preserveBigIntegers`, large integers arrive as
 * `{ $bigint: '9007199254740993' }`.
 */
export const parse = (data) => {
  if (typeof data !== 'string') {
    return data
  }

  const page = JSON.parse(data)

  return page?.preserveBigIntegers === true ? JSON.parse(data, reviveBigInteger) : page
}

/**
 * Give a response its data when Inertia reads that, which is when it is the turn of the
 * response. Another one may have changed the page on the screen by then.
 */
export const readLazily = (response, read) => {
  const define = (descriptor) => Object.defineProperty(response, 'data', {
    ...descriptor, configurable: true, enumerable: true,
  })
  const set = (value) => define({ value, writable: true })

  return define({ get: () => set(read()).data, set })
}
