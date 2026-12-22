import { createInertiaApp } from '@inertiajs/react'
import { setupModal } from 'inertia-modal/react'
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers'
import { createRoot } from 'react-dom/client'
import '../../css/app.css'
import Layout from './Components/Layout.jsx'

const pages = import.meta.glob('./Pages/**/*.jsx')
const resolve = (name) => resolvePageComponent(`./Pages/${name}.jsx`, pages)

createInertiaApp({
  title: (title) => `${title} · Mill Street`,
  resolve,
  // The same layout for every page, so that it stays mounted. It renders the modals.
  layout: () => Layout,
  setup({ el, App, props }) {
    setupModal({ resolve, page: props.initialPage })
    createRoot(el).render(<App {...props} />)
  },
})
