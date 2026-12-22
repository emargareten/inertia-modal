<script setup>
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue'
import { useModal } from 'inertia-modal/vue'

defineProps({ title: String })

const { show, close, redirect } = useModal()
</script>

<!-- A modal as a dialog. It leaves the modal once it has animated out. -->
<template>
  <TransitionRoot appear as="template" :show="show">
    <Dialog class="relative z-30" @close="close">
      <TransitionChild
        as="template"
        enter="transition duration-200"
        enter-from="opacity-0"
        leave="transition duration-150"
        leave-to="opacity-0"
        @after-leave="redirect()"
      >
        <div class="fixed inset-0 bg-tile-950/45" />
      </TransitionChild>

      <div class="fixed inset-0 overflow-y-auto">
        <div class="flex min-h-full items-start justify-center px-5 py-[12vh]">
          <TransitionChild
            as="template"
            enter="transition duration-200"
            enter-from="translate-y-3 opacity-0"
            leave="transition duration-150"
            leave-to="translate-y-3 opacity-0"
          >
            <DialogPanel class="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
              <DialogTitle class="font-display text-xl font-semibold tracking-tight">{{ title }}</DialogTitle>
              <slot :close="close" />
            </DialogPanel>
          </TransitionChild>
        </div>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
