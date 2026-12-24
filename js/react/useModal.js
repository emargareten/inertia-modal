import { router, usePage } from '@inertiajs/react'
import { useSyncExternalStore } from 'react'
import { isDirect, isServerRendered } from '../core/backdropLoader.js'
import { createModalController } from '../core/modalController.js'
import { currentPage } from './page.js'

// The modal to render, whether it shows, and how often a modal was rendered. Only changes
// in the browser, since the controller only runs from the layout effects of `<Modals>`.
let state = { modal: null, show: false, renders: 0 }
const listeners = new Set()

const setState = (changes) => {
  state = { ...state, ...changes }
  listeners.forEach((listener) => listener())
}

export const controller = createModalController({
  router,
  modal: () => currentPage()?.props?._modal,
  render: (modal) => setState(modal ? { modal, renders: state.renders + 1 } : { modal }),
  show: (visible) => setState({ show: visible }),
  // React renders the modal right after the layout effect that changed it.
  afterRender: (callback) => setTimeout(callback),
})

const subscribe = (listener) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

const snapshot = () => state

/**
 * Start with the modal of the first page, when Inertia already loaded its component. HTML from
 * a server has the modal in it, and has to match what renders first.
 */
export const startWith = (modal) => {
  state = { modal, show: isServerRendered(), renders: 1 }
}

export const useModalState = () => {
  const browserState = useSyncExternalStore(subscribe, snapshot, snapshot)
  const page = usePage()

  // A server renders pages of many users, who must not see each other's modals, so it only uses
  // the page. It only shows a modal that was opened directly.
  return typeof window === 'undefined' && isDirect(page)
    ? { modal: page.props._modal, show: true, renders: 0 }
    : browserState
}

/**
 * The modal on the screen: whether it shows, the props of the modal of the page, and how to
 * close it. `close()` hides it, such as for a transition, and `redirect()` visits the URL it
 * closes to. The props come from the page that React renders, like in Vue, so they are the
 * same on the server, and follow every page.
 */
export const useModal = () => {
  const { show } = useModalState()
  const page = usePage()

  return { show, props: page.props._modal?.props, close: controller.close, redirect: controller.redirect }
}
