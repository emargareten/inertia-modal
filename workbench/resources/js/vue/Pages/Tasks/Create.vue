<script setup>
import { Head, useForm } from '@inertiajs/vue3'
import { modalData, useModal } from 'inertia-modal/vue'
import ModalDialog from '../../Components/ModalDialog.vue'
import TaskFields from '../../Components/TaskFields.vue'

defineProps({ people: Array })

const { close } = useModal()
const form = useForm({ title: '', description: '', assignee_id: null })

// Only loads the props of the modal, so that it stays mounted and can animate out. The
// page behind it gets the new task when the modal has closed.
const save = () => form.post('/tasks', { only: [modalData()], onSuccess: close })
</script>

<template>
  <Head title="Add task" />

  <ModalDialog title="Add a task">
    <form class="mt-5 space-y-4" @submit.prevent="save">
      <TaskFields :form="form" :people="people" />
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" class="button-quiet" @click="close({ refresh: false })">Cancel</button>
        <button type="submit" class="button" :disabled="form.processing">Add task</button>
      </div>
    </form>
  </ModalDialog>
</template>
