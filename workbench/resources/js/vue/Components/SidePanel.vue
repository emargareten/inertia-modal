<script setup>
import { useModal } from 'inertia-modal/vue'
import { onMounted, onUnmounted } from 'vue'

defineProps({ label: String })

const { show, close, redirect } = useModal()

// Escape clears a search field, such as the one of the page next to the panel.
const closeOnEscape = (event) => event.key === 'Escape' && event.target.type !== 'search' && close()

onMounted(() => window.addEventListener('keydown', closeOnEscape))
onUnmounted(() => window.removeEventListener('keydown', closeOnEscape))
</script>

<!--
  A modal as a panel next to the page. It doesn't cover the page, so you can still scroll,
  filter and open other tasks while it is open.
-->
<template>
  <Transition
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="translate-x-6 opacity-0"
    leave-active-class="transition duration-150 ease-in"
    leave-to-class="translate-x-6 opacity-0"
    @after-leave="redirect()"
  >
    <aside
      v-if="show"
      :aria-label="label"
      class="fixed top-14 right-0 bottom-0 z-10 w-full max-w-md overflow-y-auto border-l border-tile-200 bg-white p-6 shadow-xl"
    >
      <slot :close="close" />
    </aside>
  </Transition>
</template>
