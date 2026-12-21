import { setResolver } from './resolver.js'
import { followVisits } from './visits.js'

export const modal = {
  install(app, { resolve } = {}) {
    if (typeof resolve !== 'function') {
      throw new Error('Inertia Modal requires a resolve option when installing the plugin.')
    }

    setResolver(resolve)

    // A server installs the plugin for every page it renders, but never visits one.
    if (typeof window !== 'undefined') {
      followVisits(app)
    }
  },
}
