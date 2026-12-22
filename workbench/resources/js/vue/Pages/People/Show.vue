<script setup>
import { Head, Link } from '@inertiajs/vue3'
import ModalDialog from '../../Components/ModalDialog.vue'

defineProps({ person: Object, tasks: Array })
</script>

<template>
  <Head :title="person.name" />

  <ModalDialog v-slot="{ close }" :title="person.name">
    <p class="mt-1 text-sm text-tile-500">{{ person.role }}</p>

    <h3 class="mt-5 text-sm font-medium">Open tasks</h3>
    <ul v-if="tasks.length > 0" class="mt-2 divide-y divide-tile-100 text-sm">
      <li v-for="task in tasks" :key="task.id">
        <Link :href="`/tasks/${task.id}`" :headers="{ 'X-Inertia-Modal-Return': 'true' }" class="block py-2 hover:text-tile-700">{{ task.title }}</Link>
      </li>
    </ul>
    <p v-else class="mt-2 text-sm text-tile-500">Nothing left to do.</p>

    <div class="mt-6 flex justify-end">
      <button type="button" class="button-quiet" @click="close">Close</button>
    </div>
  </ModalDialog>
</template>
