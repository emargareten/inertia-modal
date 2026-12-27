import { webcrypto } from 'node:crypto'

// The parts of a browser that Inertia and this package use. Requests are answered by
// `server.respond`. Import this before anything that looks for a browser.
export const origin = 'https://app.test'

/** Answers a request with a page, or with an error when the network fails. */
export const server = { respond: undefined, requests: [] }

/** Leaves a request unanswered, as if the response were still on its way. */
export const UNANSWERED = Symbol('unanswered')

const entries = []
let position = -1
let entryKey = 0
let traversalError
let timers = 0

const later = (callback) => {
  timers++

  setTimeout(() => {
    timers--
    callback()
  })
}

/** Wait until the browser has nothing left to do. */
export const settle = async () => {
  do {
    await new Promise((resolve) => setTimeout(resolve))
  } while (timers > 0)
}

const currentURL = () => entries[position]?.url ?? `${origin}/`
const location = () => Object.defineProperty(Object.assign(new URL(currentURL()), {
  replace(url) {
    tab.loaded.push(url)
  },
  reload() {
    tab.loaded.push(currentURL())
  },
}), 'href', { get: currentURL, set: (url) => tab.loaded.push(url) })

const firePopstate = () => {
  browser.dispatchEvent(Object.assign(new Event('popstate'), { state: entries[position].state }))
}

const history = {
  get state() {
    return entries[position]?.state ?? null
  },
  pushState(state, title, url) {
    const entry = { key: `entry-${entryKey++}`, state: structuredClone(state), url: new URL(url ?? '', currentURL()).href }

    entries.splice(++position, Infinity, entry)
  },
  replaceState(state, title, url) {
    if (position < 0) {
      return this.pushState(state, title, url)
    }

    entries[position] = { ...entries[position], state: structuredClone(state), url: new URL(url ?? '', currentURL()).href }
  },
  go(delta) {
    later(() => {
      position += delta
      firePopstate()
    })
  },
}

const navigation = {
  entries: () => entries.map((entry, index) => ({ ...entry, index, sameDocument: true })),
  get currentEntry() {
    return this.entries()[position]
  },
  traverseTo(key) {
    const committed = traversalError
      ? Promise.reject(traversalError)
      : new Promise((resolve) => later(() => {
        position = entries.findIndex((entry) => entry.key === key)
        resolve()
        // Browsers fire popstate some time after the navigation is committed.
        later(firePopstate)
      }))

    return { committed, finished: committed }
  },
}

/** What a test may look at or change in the browser. */
export const tab = {
  /** The URLs that the page asked the browser to load in full. */
  loaded: [],
  get url() {
    return currentURL()
  },
  get state() {
    return history.state
  },
  get position() {
    return position
  },
  get urls() {
    return entries.map(({ url }) => url)
  },
  go(delta) {
    history.go(delta)

    return settle()
  },
  /** Forget all history entries but the last ones. */
  keepEntries(count) {
    entries.splice(0, entries.length - count)
    position = entries.length - 1
  },
  async withoutNavigationAPI(callback) {
    browser.navigation = undefined

    try {
      await callback()
    } finally {
      browser.navigation = navigation
    }
  },
  async refusingToGoBack(callback) {
    traversalError = new Error('refused')

    try {
      await callback()
    } finally {
      traversalError = undefined
    }
  },
  /** Pass the callback a way to tell whether the page is encrypted in the history. */
  async withEncryption(callback) {
    browser.crypto = webcrypto

    try {
      await callback(async () => {
        // Browsers encrypt without the timers that `settle()` waits for.
        await new Promise((resolve) => setTimeout(resolve, 20))
        await settle()

        return history.state.page instanceof ArrayBuffer
      })
    } finally {
      delete browser.crypto
    }
  },
  /** The positions the page was scrolled to while running the callback. */
  async scrolledTo(callback) {
    const positions = []

    browser.scrollTo = (...scrollPosition) => positions.push(scrollPosition)

    try {
      await callback()
    } finally {
      browser.scrollTo = () => {}
    }

    return positions
  },
}

class XMLHttpRequest {
  headers = {}
  upload = {}

  open(method, url) {
    Object.assign(this, { method, url })
  }

  setRequestHeader(name, value) {
    this.headers[name.toLowerCase()] = String(value)
  }

  getAllResponseHeaders() {
    return this.responseHeaders
  }

  abort() {
    this.request.aborted = true
    this.onabort()
  }

  send() {
    const request = { method: this.method, url: this.url, headers: this.headers }
    const response = server.respond(request)

    this.request = request
    server.requests.push(request)

    // A promise answers when the test wants it to.
    response instanceof Promise ? response.then((answer) => this.receive(answer)) : this.receive(response)
  }

  receive(response) {
    if (response === UNANSWERED) {
      return
    }

    if (response instanceof Error) {
      return later(() => this.onerror())
    }

    const { header = 'x-inertia', headers = { [header]: true }, status = 200, ...page } = response

    this.status = status
    this.responseHeaders = Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join('\r\n')
    this.responseText = JSON.stringify(page)

    later(() => this.onload())
  }
}

const storage = new Map()

const element = () => new Proxy({ style: {}, classList: { add() {}, remove() {} } }, {
  get: (target, name) => name in target ? target[name] : () => null,
})

const browser = Object.assign(new EventTarget(), {
  history,
  navigation,
  navigator: { userAgent: '' },
  performance: { getEntriesByType: () => [{ type: 'navigate' }], now: () => 0 },
  requestAnimationFrame: later,
  setTimeout,
  clearTimeout,
  scrollTo() {},
  scrollX: 0,
  scrollY: 0,
  sessionStorage: {
    getItem: (name) => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
    removeItem: (name) => storage.delete(name),
  },
})

const document = Object.assign(new EventTarget(), {
  cookie: '',
  head: element(),
  body: element(),
  documentElement: element(),
  createElement: element,
  getElementById: element,
  querySelector: () => null,
  querySelectorAll: () => [],
})

Object.defineProperty(browser, 'location', { get: location })
Object.defineProperty(globalThis, 'location', { get: location, configurable: true })
Object.assign(globalThis, { window: browser, document, XMLHttpRequest })
