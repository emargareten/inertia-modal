import { usePage } from '@inertiajs/react'
import { Component, createElement, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { forgetModal, loadModal } from '../core/resolver.js'
import { rendersPage } from './page.js'
import { controller, useModalState } from './useModal.js'

/**
 * Renders a modal once its component is there. With `lazy()`, React would wait 300 ms before
 * it shows a component that it had to load.
 */
const LoadedModal = ({ modal, props }) => {
  const [loading] = useState(() => loadModal(modal))
  const [error, setError] = useState()
  const [, setLoaded] = useState(Boolean(loading.component))

  useEffect(() => {
    loading.promise.then(() => setLoaded(true), setError)
  }, [loading])

  if (error) {
    throw error
  }

  // The fixed key keeps the modal mounted when it has a prop named `key` that changes.
  return loading.component ? createElement(loading.component, { ...props, key: 'modal' }) : null
}

/**
 * Keeps an error of the modal, such as a component that failed to load after a deploy,
 * from taking down the page behind it. React reports the error. When the page brings the
 * modal again, such as when going back to it in the history, its component loads again.
 */
class ModalBoundary extends Component {
  state = { failed: false, renders: this.props.renders }

  static getDerivedStateFromProps({ renders }, state) {
    return renders === state.renders ? null : { failed: false, renders }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    forgetModal(this.props.modal)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Renders the modal of the page. It has to be inside Inertia's app, such as in a layout,
 * since modals use the page through React context, like `usePage()` and `<Deferred>` do.
 */
export const Modal = () => {
  const page = usePage()
  const { modal, renders } = useModalState()

  // The modal this `<Modal>` showed while the page had it. Suspense and Activity keep it
  // while they hide the layout for a moment, like the rest of the state of the layout.
  const shown = useRef()

  // A server renders pages of many users, who must not see each other's modals. Layout
  // effects only run in the browser, so the modal only shows there.
  useLayoutEffect(() => {
    rendersPage(page)
  }, [page])

  useLayoutEffect(() => {
    controller.update()
  }, [page.props.modal])

  useLayoutEffect(() => {
    if (modal && page.props.modal?.key === modal.key) {
      shown.current = modal.key
    }
  })

  // React renders a new page before the layout effect above takes up its modal. Until then,
  // render no modal, rather than the previous one with the props of the new page. A modal
  // that the page no longer has only stays while it leaves, in the `<Modal>` that showed it,
  // so that a `<Modal>` in another layout doesn't mount it again.
  const onPage = page.props.modal

  if (!modal || (onPage ? onPage.key !== modal.key : shown.current !== modal.key)) {
    return null
  }

  // Take the props from the page, so that new ones arrive at the same time as in `usePage()`
  // and `<Deferred>`. The modal above only has them after the layout effect.
  const { props } = onPage ?? modal

  // A new key for every modal, so that it starts with a fresh state. Suspense keeps a modal
  // that waits for something itself from hiding the page.
  return createElement(
    ModalBoundary,
    { key: modal.key, modal, renders },
    createElement(
      Suspense,
      { fallback: null },
      createElement(LoadedModal, { key: modal.component, modal, props }),
    ),
  )
}
