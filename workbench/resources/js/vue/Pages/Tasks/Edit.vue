<script setup>
import { Head, router, useForm } from '@inertiajs/vue3'
import { modalData, useModal } from 'inertia-modal/vue'
import { updateTaskInList } from '../../../updateTaskInList.js'
import ModalDialog from '../../Components/ModalDialog.vue'
import TaskFields from '../../Components/TaskFields.vue'

const props = defineProps({ task: Object, people: Array })

const { close } = useModal()
const form = useForm({
  title: props.task.title,
  description: props.task.description,
  assignee_id: props.task.assignee_id,
  done: props.task.done,
})

const save = () => form.put(`/tasks/${props.task.id}`, {
  // Keeps the modal mounted, so that it can animate out.
  only: [modalData('task')],
  onSuccess: () => {
    updateTaskInList(router, props.task.id, {
      title: form.title,
      assignee: props.people.find((person) => person.id === form.assignee_id),
    })
    close()
  },
})
</script>

<template>
  <Head title="Edit task" />

  <ModalDialog title="Edit task">
    <form class="mt-5 space-y-4" @submit.prevent="save">
      <TaskFields :form="form" :people="people" />
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" class="button-quiet" @click="close">Cancel</button>
        <button type="submit" class="button" :disabled="form.processing">Save task</button>
      </div>
    </form>
  </ModalDialog>
</template>
