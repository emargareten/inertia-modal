import { App, http, router, usePage } from '@inertiajs/vue3'
import { cloneVNode, h, inject, isVNode, toRaw, watch } from 'vue'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'
import { Modals } from './Modals.js'

const MODALS = Symbol('inertia-modal')
let rendersModals = false

/**
 * Have Inertia's `App` render the modals after the page, in the apps that use the plugin.
 * It has no option for that in Vue, so this extends its `setup`, once for all apps.
 */
const renderModals = () => {
  if (rendersModals) {
    return
  }

  const { setup } = App

  App.setup = (props, context) => {
    const options = inject(MODALS, null)
    const renderPage = setup(props, context)

    if (!options) {
      return renderPage
    }

    return () => {
      const page = renderPage()

      // Vue only passes on the attributes of `App` itself when that renders a single node.
      return [isVNode(page) ? cloneVNode(page, context.attrs) : page, h(Modals, options)]
    }
  }

  rendersModals = true
}

export const modal = {
  install(app, { wrapper, resolve } = {}) {
    // `usePage()` only has a part of the page data.
    const currentPage = () => toRaw(app.config.globalProperties.$page)

    setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page))
    renderModals()
    app.provide(MODALS, { wrapper })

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
