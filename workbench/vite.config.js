import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import laravel from 'laravel-vite-plugin'
import path from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    laravel({
      input: ['resources/js/vue/app.js', 'resources/js/react/app.jsx'],
      // Testbench serves the example from its own Laravel app. The tests of the package use
      // that app too, and Inertia would take their asset version from `public/build`.
      publicDirectory: '../vendor/orchestra/testbench-core/laravel/public',
      buildDirectory: 'workbench',
      refresh: ['app/**', 'routes/**', 'resources/views/**'],
    }),
    tailwindcss(),
    vue(),
    react(),
  ],
  resolve: {
    alias: {
      // In your app, this is `path.resolve('vendor/emargareten/inertia-modal')`.
      'inertia-modal': path.resolve('..'),
    },
    // The package has these installed as well for its own tests. An app has them once.
    dedupe: ['@inertiajs/core', '@inertiajs/vue3', 'vue', '@inertiajs/react', 'react', 'react-dom'],
  },
})
