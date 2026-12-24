import { createInertiaApp } from '@inertiajs/react'
import { setupModal } from 'inertia-modal/react'
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers'
import { createRoot } from 'react-dom/client'
import '../../css/app.css'
import Layout from './Components/Layout.jsx'

const pages = import.meta.glob('./Pages/**/*.jsx')

createInertiaApp({
  title: (title) => `${title} · Mill Street`,
  resolve: (name) => resolvePageComponent(`./Pages/${name}.jsx`, pages),
  // The same layout for every page, so that it stays mounted.
  layout: () => Layout,
  setup({ el, App, props }) {
    createRoot(el).render(setupModal(<App {...props} />))
  },
})
