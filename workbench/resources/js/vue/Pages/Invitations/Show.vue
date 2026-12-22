<script setup>
import { Head } from '@inertiajs/vue3'
import ModalDialog from '../../Components/ModalDialog.vue'

defineProps({ person: Object })
</script>

<template>
  <Head title="Invitation accepted" />

  <ModalDialog v-slot="{ close }" :title="`${person.name} joined the team`">
    <p class="mt-2 text-sm leading-relaxed">
      They start as {{ person.role.toLowerCase() }}. You can assign tasks to them from now on.
    </p>
    <div class="mt-6 flex justify-end">
      <button type="button" class="button" @click="close">See the team</button>
    </div>
  </ModalDialog>
</template>
