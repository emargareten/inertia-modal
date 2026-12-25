import { Window } from 'happy-dom'

const directPage = {
  component: 'Items/Show',
  props: {
    errors: {},
    _modal: { component: 'Items/Show', baseUrl: '/items', props: { title: 'Item 1' }, direct: true },
  },
  url: '/items/1',
  version: null,
}

const pageBehind = { component: 'Items/Index', props: { errors: {} }, url: '/items', version: null }

const later = (callback) => setTimeout(callback, 20)

/**
 * Start a browser with the HTML of a server, for a modal that is opened directly. Use this
 * before anything that looks for a browser. Any request gets the page behind the modal.
 */
export const startBrowser = (html) => {
  const window = new Window({ url: 'https://app.test/items/1' })

  window.document.body.innerHTML = `
    <script data-page="app" type="application/json">${JSON.stringify(directPage)}</script>
    <div data-server-rendered="true" id="app">${html}</div>
  `

  class XMLHttpRequest {
    upload = {}
    status = 200

    open(method, url) {
      const { pathname, search } = new URL(url, window.location.href)

      this.responseText = JSON.stringify({ ...pageBehind, url: `${pathname}${search}` })
    }

    setRequestHeader() {}
    getAllResponseHeaders = () => 'x-inertia: true'
    send = () => later(() => this.onload())
  }

  Object.assign(window, { XMLHttpRequest, scrollTo() {}, requestAnimationFrame: later })

  const names = ['document', 'location', 'CustomEvent', 'Element', 'HTMLElement', 'SVGElement', 'MathMLElement', 'HTMLIFrameElement', 'XMLHttpRequest']

  for (const name of names) {
    globalThis[name] = window[name]
  }

  globalThis.window = window

  const root = window.document.getElementById('app')

  return {
    html: () => root.innerHTML,

    /** Wait until the app shows this, as the frameworks and Inertia work in the background. */
    async shows(expected) {
      for (let tries = 0; root.innerHTML !== expected; tries++) {
        if (tries === 200) {
          throw new Error(`Timed out with ${root.innerHTML}`)
        }

        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    },
  }
}
