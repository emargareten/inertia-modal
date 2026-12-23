import { router, usePage } from '@inertiajs/vue3'
import { computed, defineAsyncComponent, getCurrentInstance, h, inject, nextTick, provide, ref, watch } from 'vue'
import { isServerRendered } from '../core/backdropLoader.js'
import { createModalController } from '../core/modalController.js'
import { loadModal } from '../core/resolver.js'

const page = usePage()
const modal = computed(() => page.props?._modal)
const props = computed(() => modal.value?.props)

const show = ref(false)
const vnode = ref()

// The key, name and component of the modal that was rendered last.
let rendered = {}

const controller = createModalController({
  router,
  modal: () => modal.value,
  render: (current) => {
    if (!current) {
      vnode.value = false

      return
    }

    const { key, component: name } = current

    // Keep the component of the same modal, since another one would mount it again.
    if (key !== rendered.key || name !== rendered.name) {
      const component = loadModal(current).component ?? defineAsyncComponent(() => loadModal(current).promise)

      rendered = { key, name, component }
    }

    vnode.value = h(rendered.component, { ...current.props, key })
  },
  show: (visible) => {
    show.value = visible
  },
  afterRender: nextTick,
})

// A server renders pages of many users, who must not see each other's modals. These are
// only shown in the browser.
if (typeof window !== 'undefined') {
  // Two levels deep covers the modal and its props, which are passed to the component.
  // The component itself reacts to changes within a prop.
  watch(modal, () => controller.update(), { deep: 2, immediate: true })
}

/**
 * Render the modal of the first page along with that page, when Inertia already loaded its
 * component. HTML from a server has the modal in it, and has to match what renders first.
 */
export const startWith = (component) => {
  const { key, component: name } = modal.value

  rendered = { key, name, component }
  controller.update()
  show.value = isServerRendered()
}

const onScreen = { show, vnode, close: controller.close, redirect: controller.redirect, props }

const SERVER_MODAL = Symbol('inertia-modal on a server')

/**
 * Give what a server renders the modal of its own page. The server may render the pages of
 * other users at the same time, such as while a component waits for data, and then `usePage()`
 * has another page. The modal only shows when it was opened directly, since it comes after the
 * page otherwise.
 */
export const provideServerModal = (component) => {
  const current = modal.value
  const isShown = Boolean(current?.direct)

  provide(SERVER_MODAL, {
    ...onScreen,
    show: ref(isShown),
    vnode: ref(isShown && component ? h(component, { ...current.props, key: current.key }) : undefined),
    props: computed(() => current?.props),
  })
}

export const useModal = () => ({
  ...(typeof window === 'undefined' && getCurrentInstance() ? inject(SERVER_MODAL, onScreen) : onScreen),
})
