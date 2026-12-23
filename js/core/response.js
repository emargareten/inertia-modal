export const parse = (data) => typeof data === 'string' ? JSON.parse(data) : data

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
