import { usePage } from '@inertiajs/react'
import { Component, createElement, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { forgetModal, loadModal } from '../core/resolver.js'
import { rendersPage } from './page.js'
import { controller, useModalState } from './useModal.js'

/**
 * Renders a modal once its component is there. With `lazy()`, React would wait 300 ms before
 * it shows a component that it had to load. Inertia already `loaded` the one of a modal that
 * was opened directly.
 */
const LoadedModal = ({ modal, props, loaded }) => {
  const [loading] = useState(() => loaded?.key === modal.key ? loaded : loadModal(modal))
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
 * Keeps an error of what it renders, and the time that takes to load, away from the page.
 */
const Contained = ({ modal, renders, children }) => createElement(
  ModalBoundary,
  { modal, renders },
  createElement(Suspense, { fallback: null }, children),
)

/**
 * Renders the modal of the page, inside the `wrapper` of the app if it has one.
 */
export const Modals = ({ wrapper, loaded }) => {
  const page = usePage()
  const { modal, renders } = useModalState()
  const onPage = page.props._modal

  // A server renders pages of many users, who must not see each other's modals. Layout
  // effects only run in the browser, so the modal only shows there.
  useLayoutEffect(() => {
    rendersPage(page)
  }, [page])

  useLayoutEffect(() => {
    controller.update()
  }, [onPage])

  // A server only has the component of a modal that Inertia loaded.
  if (!modal || (typeof window === 'undefined' && !loaded)) {
    return null
  }

  // Take the props from the page, so that new ones arrive at the same time as in `usePage()`
  // and `<Deferred>`. The modal above only has them after the layout effect.
  const { key, props } = onPage ?? modal

  // React renders a new page before the layout effect above takes up its modal. Until then,
  // render no modal, rather than the previous one with the props of the new page. A modal
  // that the page no longer has stays while it leaves. A new key for every modal, so that it
  // starts with a fresh state.
  const content = key === modal.key && createElement(
    Contained,
    { key, modal, renders },
    createElement(LoadedModal, { key: modal.component, modal, props, loaded }),
  )

  return wrapper ? createElement(Contained, { modal, renders }, createElement(wrapper, null, content)) : content
}
