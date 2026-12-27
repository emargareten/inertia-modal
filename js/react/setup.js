import { App, http, router } from '@inertiajs/react'
import { cloneElement, createElement, Fragment, StrictMode } from 'react'
import { isDirect } from '../core/backdropLoader.js'
import { restoreModal } from '../core/rememberedModal.js'
import { setResolver } from '../core/resolver.js'
import { followVisits } from '../core/visits.js'
import { Modals } from './Modals.js'
import { currentPage, followPages, onModalChange, showsPage } from './page.js'
import { controller, startWith } from './useModal.js'

/**
 * Set up modals. Takes the element of Inertia's `App` and returns one that renders the modals
 * after the page. Call this once, in the `setup` or `withApp` callback of `createInertiaApp()`.
 * Modals load like the pages of the app, unless they get a `resolve` callback of their own.
 */
export const setupModal = (app, { wrapper, resolve } = {}) => {
  // The `strictMode` option of Inertia puts the app in there.
  if (app?.type === StrictMode) {
    return cloneElement(app, null, setupModal(app.props.children, { wrapper, resolve }))
  }

  if (app?.type !== App) {
    throw new Error('setupModal() requires the element of Inertia\'s App itself, such as setupModal(<App {...props} />).')
  }

  const { initialPage, initialComponent, children: render = ({ renderPage }) => renderPage() } = app.props

  setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page))

  if (typeof window !== 'undefined') {
    restoreModal(initialPage)
  }

  // The page of a modal that was opened directly has the component of the modal. The app may
  // load modals in another way than pages though.
  const loaded = isDirect(initialPage) && initialComponent && !resolve
    ? { key: initialPage.props._modal.key, component: initialComponent, promise: Promise.resolve(initialComponent) }
    : undefined

  // A server sets up the app for every page it renders, but never visits one.
  if (typeof window !== 'undefined') {
    if (loaded) {
      startWith(initialPage.props._modal)
    }

    // A modal may already close in a layout effect, which React runs before the one of `<Modals>`.
    showsPage(initialPage)
    followVisits({ router, http, page: currentPage, onModalChange, closeModal: controller.close })
    followPages(router)
  }

  // Modals use the page through React context, like `usePage()` and `<Deferred>` do, which
  // only works inside Inertia's app.
  return cloneElement(app, null, (page) => createElement(
    Fragment,
    null,
    // The page behind a modal that was opened directly is not there at first.
    isDirect(page) ? null : render(page),
    createElement(Modals, { wrapper, loaded }),
  ))
}
