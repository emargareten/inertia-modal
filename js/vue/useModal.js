import { router, usePage } from '@inertiajs/vue3'
import { computed, defineAsyncComponent, h, nextTick, ref, watch } from 'vue'
import { createModalController } from '../core/modalController.js'
import { loadModal } from '../core/resolver.js'

const page = usePage()
const modal = computed(() => page.props?.modal)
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

export const useModal = () => ({ show, vnode, close: controller.close, redirect: controller.redirect, props })
