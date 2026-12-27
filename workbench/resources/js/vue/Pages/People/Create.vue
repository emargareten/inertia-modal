<script setup>
import { Head, useForm } from '@inertiajs/vue3'
import { modalData, useModal } from 'inertia-modal/vue'
import ModalDialog from '../../Components/ModalDialog.vue'

const { close } = useModal()
const form = useForm({ name: '', role: '' })

const save = () => form.post('/people', { only: [modalData()], onSuccess: close })
</script>

<template>
  <Head title="Add person" />

  <ModalDialog title="Add a person">
    <form class="mt-5 space-y-4" @submit.prevent="save">
      <label class="block text-sm">
        <span class="mb-1 block font-medium">Name</span>
        <input v-model="form.name" type="text" class="field" :aria-invalid="Boolean(form.errors.name)">
        <span v-if="form.errors.name" class="mt-1 block text-red-700">{{ form.errors.name }}</span>
      </label>
      <label class="block text-sm">
        <span class="mb-1 block font-medium">Role</span>
        <input v-model="form.role" type="text" class="field" :aria-invalid="Boolean(form.errors.role)">
        <span v-if="form.errors.role" class="mt-1 block text-red-700">{{ form.errors.role }}</span>
      </label>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" class="button-quiet" @click="close({ refresh: false })">Cancel</button>
        <button type="submit" class="button" :disabled="form.processing">Add person</button>
      </div>
    </form>
  </ModalDialog>
</template>
