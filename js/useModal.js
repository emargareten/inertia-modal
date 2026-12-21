import { router, usePage } from '@inertiajs/vue3'
import { computed, defineAsyncComponent, h, nextTick, ref, watch } from 'vue'
import { closeURL } from './backdrop.js'
import { CLOSE_HEADER } from './modalHeaders.js'
import { dropModal } from './modalHistory.js'
import { resolveComponent } from './resolver.js'

const page = usePage()
const modal = computed(() => page.props?.modal)
const props = computed(() => modal.value?.props)

const show = ref(false)
const vnode = ref()

let componentName
let component
let closedKey

const isClosed = () => closedKey !== undefined && closedKey === modal.value?.key

const close = () => {
  closedKey = modal.value?.key
  show.value = false
}

const showModal = () => {
  const name = modal.value?.component

  if (!name) {
    return close()
  }

  // A response may still change the props of a modal that is closing.
  if (isClosed()) {
    return
  }

  closedKey = undefined

  if (name !== componentName) {
    componentName = name
    component = defineAsyncComponent(() => resolveComponent(name))
  }

  vnode.value = h(component, { ...props.value, key: modal.value.key })

  nextTick(() => (show.value = Boolean(modal.value) && !isClosed()))
}

/**
 * Open a modal again that could not be closed, if it is still there.
 */
const reopen = (key) => {
  if (modal.value?.key === key) {
    closedKey = undefined
    showModal()
  }
}

/**
 * Run the callback after the visit that interrupted another one.
 */
const afterInterruption = (callback) => {
  const stopListening = router.on('finish', ({ detail: { visit } }) => {
    // Async visits, such as polling, do not interrupt others.
    if (!visit.async && !visit.interrupted) {
      stopListening()
      callback()
    }
  })
}

// A server renders pages of many users, who must not see each other's modals. These are
// only shown in the browser.
if (typeof window !== 'undefined') {
  // Two levels deep covers the modal and its props, which are passed to the component.
  // The component itself reacts to changes within a prop.
  watch(modal, showModal, { deep: 2, immediate: true })
}

/**
 * Visit the close URL of the modal, or the page behind it when that was loaded with other
 * data while the modal was open, and drop the modal from the browser history,
 * so that going back does not open it again. Pass `replace: false` to keep it.
 *
 * The modal stays open when the visit is cancelled, and opens again when it fails.
 *
 * @param {import('@inertiajs/core').VisitOptions} options
 */
const redirect = (options = {}) => {
  const { key, redirectURL } = modal.value ?? {}
  const url = modal.value && closeURL(modal.value)

  if (!url) {
    vnode.value = false

    return
  }

  let before
  const stopListening = router.on('before', (event) => {
    before = event
  })

  router.visit(url, dropModal(url, {
    ...options,
    headers: { ...options.headers, [CLOSE_HEADER]: 'true' },
    onFinish: (visit) => {
      visit.interrupted ? afterInterruption(() => reopen(key)) : reopen(key)

      return options.onFinish?.(visit)
    },
  }, redirectURL))

  stopListening()

  // Inertia fires no event when the `onBefore` callback cancels the visit.
  if (!before || before.defaultPrevented) {
    return reopen(key)
  }

  closedKey = key
  vnode.value = false
}

export const useModal = () => ({ show, vnode, close, redirect, props })
