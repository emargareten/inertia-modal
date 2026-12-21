let resolver

export const setResolver = (callback) => {
  resolver = callback
}

export const resolveComponent = async (name) => {
  if (!resolver) {
    throw new Error('Inertia Modal requires a component resolver. Pass a resolve callback when installing the modal plugin.')
  }

  const module = await resolver(name)

  return module.default || module
}
