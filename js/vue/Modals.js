import { defineComponent, h } from 'vue'
import { useModal } from './useModal.js'

/**
 * Renders the modal of the page, inside the `wrapper` of the app if it has one.
 */
export const Modals = defineComponent({
  props: ['wrapper'],
  setup(props) {
    const { vnode } = useModal()

    return () => props.wrapper && vnode.value ? h(props.wrapper, null, () => vnode.value) : vnode.value
  },
})
