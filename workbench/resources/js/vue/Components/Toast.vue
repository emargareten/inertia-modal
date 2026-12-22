<script setup>
import { router } from '@inertiajs/vue3'
import { onUnmounted, ref } from 'vue'

const message = ref()
let timer

const stopListening = router.on('flash', ({ detail: { flash } }) => {
  if (!flash.message) {
    return
  }

  clearTimeout(timer)
  message.value = flash.message
  timer = setTimeout(() => (message.value = undefined), 3000)
})

onUnmounted(() => {
  stopListening()
  clearTimeout(timer)
})
</script>

<template>
  <div role="status" class="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center">
    <Transition
      enter-active-class="transition duration-200"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-200"
      leave-to-class="opacity-0"
    >
      <p v-if="message" class="rounded-md bg-tile-950 px-4 py-2.5 text-sm text-white shadow-lg">{{ message }}</p>
    </Transition>
  </div>
</template>
