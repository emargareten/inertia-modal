import { router } from '@inertiajs/react'
import { Window } from 'happy-dom'
import { after } from 'node:test'
import { createRoot } from 'react-dom/client'
import { tab } from './browser.js'

/**
 * Where apps render into, in a document of its own, which the fake browser doesn't have. Import
 * this after the fake browser, like anything that looks for a browser while it loads.
 */
export const container = new Window().document.createElement('div')
export const root = createRoot(container)

/** Wait until the condition holds, as React and Inertia work in the background. */
export const until = async (condition) => {
  for (let tries = 0; !condition(); tries++) {
    if (tries === 200) {
      throw new Error(`Timed out at ${tab.url} with ${container.innerHTML}`)
    }

    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Wait until the page and the modal are on the screen, and the browser is at the URL. */
export const shows = (html, url) => until(() => container.innerHTML === html && (!url || tab.url === url))

after(() => {
  root.unmount()
  router.flushAll()
})
