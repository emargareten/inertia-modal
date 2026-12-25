import { usePage } from '@inertiajs/vue3'
import { computed, getCurrentInstance, inject, nextTick, onMounted, provide, ref } from 'vue'
import { pageURL, serverPageURL } from '../core/backdrop.js'

const page = usePage()
const pageUrl = computed(() => pageURL(page))

const SERVER_PAGE_URL = Symbol('inertia-modal page URL on a server')

/**
 * Give the app the URL that a server has for the page. While the server renders, `usePage()` may
 * already have the page of another user, like for the modal. The browser needs it for a modal that
 * it takes over from the HTML of the server.
 */
export const provideServerPageUrl = () => provide(SERVER_PAGE_URL, ref(serverPageURL(page)))

/**
 * Whether the component is about to take over HTML of the server. Vue then gives it an element that
 * is on the screen before it renders.
 */
const takesOver = ({ isMounted, vnode }) => !isMounted && Boolean(vnode.el?.isConnected)

/**
 * Start with the URL that the server had, since what renders first has to match its HTML. An
 * asynchronous component takes that over later than the rest of the app.
 */
const startWithServerUrl = (serverPageUrl, component) => {
  const isMounted = ref(false)
  const update = () => {
    isMounted.value = component.isMounted
  }

  // Vue has no `onMounted()` for a call in a template, which renders right away.
  onMounted(update, component)
  nextTick(update)

  return computed(() => isMounted.value ? pageUrl.value : serverPageUrl.value)
}

/**
 * The URL of the page itself, also while a modal is open over it. `usePage().url` and the address
 * bar have the one of the modal then.
 */
export const usePageUrl = () => {
  const component = getCurrentInstance()
  const serverPageUrl = component && inject(SERVER_PAGE_URL, null)

  if (!serverPageUrl) {
    return pageUrl
  }

  if (typeof window === 'undefined') {
    return serverPageUrl
  }

  return takesOver(component) ? startWithServerUrl(serverPageUrl, component) : pageUrl
}
