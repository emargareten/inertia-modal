<script setup>
import { Deferred, Head, Link, router, useForm } from '@inertiajs/vue3'
import { modalData } from 'inertia-modal/vue'
import { watchEffect } from 'vue'
import { updateTaskInList } from '../../../updateTaskInList.js'
import SidePanel from '../../Components/SidePanel.vue'

const props = defineProps({ task: Object, comments: Array })

// Modals that open from here come back to this task when they close.
const returnHere = { 'X-Inertia-Modal-Return': 'true' }

// The server marks a task as read when it opens. This waits for the comments, since Inertia
// drops an answer that arrives while something else changes the page.
watchEffect(() => props.comments && updateTaskInList(router, props.task.id, { unread: false }))

const toggle = () => {
  const done = !props.task.done

  router.put(`/tasks/${props.task.id}`, { ...props.task, done }, {
    // Loads the task in the modal and the counts of the page behind it in one visit.
    only: [modalData('task'), 'stats'],
    onSuccess: () => updateTaskInList(router, props.task.id, { done }),
  })
}

const remove = () => router.delete(`/tasks/${props.task.id}`)

const comment = useForm({ body: '' })

const send = () => comment.post(`/tasks/${props.task.id}/comments`, {
  only: [modalData('comments')],
  onSuccess: () => comment.reset(),
})
</script>

<template>
  <Head :title="task.title" />

  <SidePanel v-slot="{ close }" label="Task">
    <div class="flex items-center gap-2">
      <button type="button" class="button-quiet" @click="toggle">{{ task.done ? 'Reopen' : 'Mark as done' }}</button>
      <Link :href="`/tasks/${task.id}/edit`" :headers="returnHere" class="button-quiet">Edit</Link>
      <button type="button" class="button-quiet" @click="remove">Delete</button>
      <button type="button" class="ml-auto cursor-pointer rounded-md px-2 py-1 text-sm text-tile-500 hover:text-tile-950" @click="close">Close</button>
    </div>

    <h2 class="mt-6 font-display text-2xl leading-tight font-semibold tracking-tight" :class="{ 'text-tile-500 line-through': task.done }">
      {{ task.title }}
    </h2>
    <p class="mt-2 text-sm">
      Assigned to
      <Link :href="`/people/${task.assignee.id}`" :headers="returnHere" class="text-link">{{ task.assignee.name }}</Link>
    </p>
    <p v-if="task.description" class="mt-4 text-sm leading-relaxed whitespace-pre-line">{{ task.description }}</p>

    <h3 class="mt-8 text-sm font-medium">Comments</h3>
    <Deferred :data="modalData('comments')">
      <template #fallback>
        <p class="mt-3 text-sm text-tile-500">Loading comments…</p>
      </template>
      <ul v-if="comments.length > 0" class="mt-3 space-y-4 text-sm">
        <li v-for="item in comments" :key="item.id">
          <p><span class="font-medium">{{ item.author.name }}</span> <span class="text-tile-500">{{ item.when }}</span></p>
          <p class="mt-0.5 leading-relaxed">{{ item.body }}</p>
        </li>
      </ul>
      <p v-else class="mt-3 text-sm text-tile-500">No comments on this task.</p>
    </Deferred>

    <form class="mt-6" @submit.prevent="send">
      <textarea v-model="comment.body" rows="2" class="field" placeholder="Write a comment" aria-label="Comment" />
      <p v-if="comment.errors.body" class="mt-1 text-sm text-red-700">{{ comment.errors.body }}</p>
      <button type="submit" class="button mt-2" :disabled="comment.processing">Add comment</button>
    </form>
  </SidePanel>
</template>
