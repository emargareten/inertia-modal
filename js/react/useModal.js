import { router, usePage } from '@inertiajs/react'
import { useSyncExternalStore } from 'react'
import { createModalController } from '../core/modalController.js'
import { currentPage, onModalChange } from './page.js'

// The modal to render, whether it shows, and how often a modal was rendered. Only changes
// in the browser, since the controller only runs from the layout effects of `<Modal>` and
// from changes of the page, which a server doesn't follow.
let state = { modal: null, show: false, renders: 0 }
const listeners = new Set()

const setState = (changes) => {
  state = { ...state, ...changes }
  listeners.forEach((listener) => listener())
}

export const controller = createModalController({
  router,
  modal: () => currentPage()?.props?.modal,
  render: (modal) => setState(modal ? { modal, renders: state.renders + 1 } : { modal }),
  show: (visible) => setState({ show: visible }),
  // React renders the modal right after the layout effect that changed it.
  afterRender: (callback) => setTimeout(callback),
})

// `<Modal>` updates the modal as it renders a page. A page without `<Modal>`, such as one
// with another layout, still closes the modal, like it does in Vue.
onModalChange(() => {
  if (!currentPage()?.props?.modal) {
    controller.update()
  }
})

const subscribe = (listener) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

const snapshot = () => state

export const useModalState = () => useSyncExternalStore(subscribe, snapshot, snapshot)

/**
 * The modal on the screen: whether it shows, the props of the modal of the page, and how to
 * close it. `close()` hides it, such as for a transition, and `redirect()` visits the URL it
 * closes to. The props come from the page that React renders, like in Vue, so they are the
 * same on the server, and follow every page.
 */
export const useModal = () => {
  const { show } = useModalState()
  const page = usePage()

  return { show, props: page.props.modal?.props, close: controller.close, redirect: controller.redirect }
}
