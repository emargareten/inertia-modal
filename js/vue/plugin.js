import { http, router, usePage } from '@inertiajs/vue3'
import { toRaw, watch } from 'vue'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'

export const modal = {
  install(app, { resolve } = {}) {
    // `usePage()` only has a part of the page data.
    const currentPage = () => toRaw(app.config.globalProperties.$page)

    setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page))

    // A server installs the plugin for every page it renders, but never visits one.
    if (typeof window === 'undefined') {
      return
    }

    const page = usePage()

    followVisits({
      router,
      http,
      page: currentPage,
      onModalChange: (callback) => watch(() => page.props?.modal, callback),
    })
  },
}
