<script setup>
import { Head, Link } from '@inertiajs/vue3'
import { openModal } from 'inertia-modal/vue'

defineProps({ people: Array })
</script>

<template>
  <Head title="People" />

  <div class="flex items-center justify-between gap-4">
    <h1 class="font-display text-3xl font-semibold tracking-tight">Who’s doing what</h1>
    <button type="button" class="button-quiet" @click="openModal('/people/create', 'People/Create')">Add person</button>
  </div>

  <ul class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <li v-for="person in people" :key="person.id">
      <Link :href="`/people/${person.id}`" class="block rounded-xl border border-tile-200 bg-white p-4 hover:border-tile-500">
        <span class="block font-medium">{{ person.name }}</span>
        <span class="mt-0.5 flex justify-between text-sm text-tile-500">
          <span>{{ person.role }}</span>
          <span class="tabular-nums">{{ person.open_tasks_count }} open</span>
        </span>
      </Link>
    </li>
  </ul>
</template>
