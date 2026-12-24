<script setup>
import { Link, router, usePage } from '@inertiajs/vue3'
import { usePageUrl } from 'inertia-modal/vue'
import Toast from './Toast.vue'

const page = usePage()
// The one of the page, also while a modal is open over it.
const pageUrl = usePageUrl()

// The server redirects to a modal, which opens over the people page from anywhere.
const accept = () => router.post(`/invitations/${page.props.invitation.id}`)
</script>

<template>
  <div class="min-h-screen">
    <header class="sticky top-0 z-20 bg-tile-700 text-white">
      <div class="mx-auto flex h-14 max-w-6xl items-center gap-3 px-5 whitespace-nowrap sm:gap-6">
        <Link href="/tasks" class="font-display text-lg font-semibold tracking-tight max-sm:hidden">Mill Street</Link>
        <nav class="flex gap-1 text-sm">
          <Link
            v-for="[label, href] in [['Tasks', '/tasks'], ['People', '/people']]"
            :key="href"
            :href="href"
            class="rounded-md px-3 py-1.5 hover:bg-tile-800 aria-[current]:bg-tile-800"
            :aria-current="pageUrl.startsWith(href) ? 'page' : undefined"
          >
            {{ label }}
          </Link>
        </nav>
        <!-- The server loads the page again with the other framework, so this is a plain link. -->
        <p class="ml-auto flex rounded-md bg-tile-800 p-0.5 text-xs">
          <span aria-current="true" class="rounded bg-white px-2 py-1 font-medium text-tile-800">Vue</span>
          <a href="/framework/react" class="rounded px-2 py-1 hover:bg-tile-700">React</a>
        </p>
        <Link href="/tasks/create" class="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-tile-800 hover:bg-tile-100">
          Add task
        </Link>
      </div>
    </header>

    <div v-if="page.props.invitation" class="border-b border-tile-200 bg-white">
      <p class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
        {{ page.props.invitation.name }} hasn’t answered the invitation yet.
        <button type="button" class="text-link cursor-pointer" @click="accept">Accept it for them</button>
      </p>
    </div>

    <main class="mx-auto max-w-6xl px-5 py-8">
      <slot />
    </main>

    <Toast />
  </div>
</template>
