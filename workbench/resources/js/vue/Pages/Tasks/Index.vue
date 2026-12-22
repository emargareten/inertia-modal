<script setup>
import { Deferred, Head, InfiniteScroll, Link, router } from '@inertiajs/vue3'
import { onUnmounted, ref, watch } from 'vue'

const props = defineProps({ filters: Object, tasks: Object, stats: Object })

const status = ref(props.filters.status)
const search = ref(props.filters.search)
let timer

// Loads other tasks for the page on the screen. With a task open, the modal stays open and
// the page behind it changes. The URL of the modal doesn't have the filters of the page, so
// send all of them, also the empty ones, instead of removing them from the URL.
const filter = () => router.reload({
  data: { status: status.value, search: search.value, page: 1 },
  only: ['tasks', 'filters'],
  reset: ['tasks'],
  replace: true,
})

watch(status, filter)
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(filter, 250)
})

onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <Head title="Tasks" />

  <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
    <h1 class="font-display text-3xl font-semibold tracking-tight">Before we open</h1>
    <p class="text-sm text-tile-500 tabular-nums">
      <Deferred data="stats">
        <template #fallback>Counting tasks…</template>
        <span data-test="stats">{{ stats.open }} open, {{ stats.done }} done, {{ stats.unread }} unread</span>
      </Deferred>
    </p>
  </div>

  <div class="mt-6 flex flex-wrap items-center gap-3">
    <fieldset class="flex rounded-md border border-tile-200 bg-white p-0.5 text-sm">
      <legend class="sr-only">Show</legend>
      <label
        v-for="[value, label] in [['all', 'All'], ['open', 'Open'], ['done', 'Done']]"
        :key="value"
        class="cursor-pointer rounded px-3 py-1.5 has-checked:bg-tile-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-tile-700"
      >
        <input v-model="status" type="radio" name="status" :value="value" class="sr-only">
        {{ label }}
      </label>
    </fieldset>
    <input v-model="search" type="search" class="field max-w-60" placeholder="Search tasks" aria-label="Search tasks">
  </div>

  <InfiniteScroll data="tasks" preserve-url class="mt-5">
    <ul class="divide-y divide-tile-100 overflow-hidden rounded-xl border border-tile-200 bg-white">
      <li v-for="task in tasks.data" :key="task.id">
        <Link :href="`/tasks/${task.id}`" class="flex items-center gap-3 px-4 py-3.5 hover:bg-tile-50 focus-visible:-outline-offset-2">
          <span class="size-2 shrink-0 rounded-full" :class="task.unread ? 'bg-butter' : ''" />
          <span class="min-w-0 truncate" :class="{ 'font-medium': task.unread, 'text-tile-500 line-through': task.done }">{{ task.title }}</span>
          <span v-if="task.unread" class="sr-only">Unread</span>
          <span class="ml-auto shrink-0 text-sm text-tile-500">{{ task.assignee.name }}</span>
        </Link>
      </li>
    </ul>
    <p v-if="tasks.data.length === 0" class="py-10 text-center text-sm text-tile-500">No tasks match this search.</p>
    <template #loading>
      <p class="py-4 text-center text-sm text-tile-500">Loading more tasks…</p>
    </template>
  </InfiniteScroll>
</template>
