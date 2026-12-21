import { http, router, usePage } from '@inertiajs/vue3'
import { toRaw, watch } from 'vue'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'

export const modal = {
  install(app, { resolve } = {}) {
    if (typeof resolve !== 'function') {
      throw new Error('Inertia Modal requires a resolve option when installing the plugin.')
    }

    setResolver(resolve)

    // A server installs the plugin for every page it renders, but never visits one.
    if (typeof window === 'undefined') {
      return
    }

    const page = usePage()

    followVisits({
      router,
      http,
      // `usePage()` only has a part of the page data.
      page: () => toRaw(app.config.globalProperties.$page),
      onModalChange: (callback) => watch(() => page.props?.modal, callback),
    })
  },
}
