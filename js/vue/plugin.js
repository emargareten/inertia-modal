import { App, http, router, usePage } from '@inertiajs/vue3'
import { cloneVNode, getCurrentInstance, h, inject, isVNode, toRaw, watch } from 'vue'
import { isDirect, isServerRendered } from '../core/backdropLoader.js'
import { restoreModal } from '../core/rememberedModal.js'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'
import { Modals } from './Modals.js'
import { dropTeleportedModal } from './teleport.js'
import { controller, provideServerModal, startWith } from './useModal.js'
import { provideServerPageUrl } from './usePageUrl.js'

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

    if (options && typeof window !== 'undefined') {
      restoreModal(props.initialPage)
    }

    const renderPage = setup(props, context)

    if (!options) {
      return renderPage
    }

    // The page of a modal that was opened directly has the component of the modal. The app may
    // load modals in another way than pages though.
    const component = isDirect(usePage()) && !options.resolve ? props.initialComponent : undefined

    // A server does not load components while it renders.
    if (typeof window === 'undefined') {
      provideServerModal(component)
      provideServerPageUrl()
    } else if (component && !dropTeleportedModal(getCurrentInstance().vnode.el)) {
      startWith(component)

      if (isServerRendered()) {
        provideServerPageUrl()
      }
    }

    return () => {
      // The page behind the modal is not there yet.
      const page = isDirect(usePage()) ? null : renderPage()

      // Vue only passes on the attributes of `App` itself when that renders a single node.
      return [isVNode(page) ? cloneVNode(page, context.attrs) : page, h(Modals, { wrapper: options.wrapper })]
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
    app.provide(MODALS, { wrapper, resolve })

    // A server installs the plugin for every page it renders, but never visits one.
    if (typeof window === 'undefined') {
      return
    }

    const page = usePage()

    followVisits({
      router,
      http,
      page: currentPage,
      onModalChange: (callback) => watch(() => page.props?._modal, callback),
      closeModal: controller.close,
    })
  },
}
