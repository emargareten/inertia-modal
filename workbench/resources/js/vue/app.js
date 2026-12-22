import { createInertiaApp } from '@inertiajs/vue3'
import { modal } from 'inertia-modal/vue'
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers'
import { createApp, h } from 'vue'
import '../../css/app.css'
import Layout from './Components/Layout.vue'

const pages = import.meta.glob('./Pages/**/*.vue')
const resolve = (name) => resolvePageComponent(`./Pages/${name}.vue`, pages)

createInertiaApp({
  title: (title) => `${title} · Mill Street`,
  resolve,
  // The same layout for every page, so that it stays mounted. It renders the modals.
  layout: () => Layout,
  setup({ el, App, props, plugin }) {
    createApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal, { resolve })
      .mount(el)
  },
})
