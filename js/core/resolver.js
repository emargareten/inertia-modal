let resolver

/**
 * Set the callback that loads the component of a modal by its name.
 */
export const setResolver = (callback) => {
  if (typeof callback !== 'function') {
    throw new Error('The resolve option of Inertia Modal has to be a function.')
  }

  resolver = callback
}

export const resolveComponent = async (name) => {
  if (!resolver) {
    throw new Error('Set up Inertia Modal first, with the `modal` plugin in Vue or `setupModal()` in React.')
  }

  const module = await resolver(name)

  return module.default || module
}
