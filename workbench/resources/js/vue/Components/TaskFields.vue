<script setup>
defineProps({ form: Object, people: Array })
</script>

<template>
  <label class="block text-sm">
    <span class="mb-1 block font-medium">Title</span>
    <input v-model="form.title" type="text" class="field" :aria-invalid="Boolean(form.errors.title)">
    <span v-if="form.errors.title" class="mt-1 block text-red-700">{{ form.errors.title }}</span>
  </label>

  <label class="block text-sm">
    <span class="mb-1 block font-medium">Assigned to</span>
    <select v-model="form.assignee_id" class="field" :aria-invalid="Boolean(form.errors.assignee_id)">
      <option :value="null" disabled>Choose a person</option>
      <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}</option>
    </select>
    <span v-if="form.errors.assignee_id" class="mt-1 block text-red-700">{{ form.errors.assignee_id }}</span>
  </label>

  <label class="block text-sm">
    <span class="mb-1 block font-medium">Description</span>
    <textarea v-model="form.description" rows="4" class="field" />
    <span v-if="form.errors.description" class="mt-1 block text-red-700">{{ form.errors.description }}</span>
  </label>
</template>
