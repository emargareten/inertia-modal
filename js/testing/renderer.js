import { createRenderer } from 'vue'

/**
 * Creates apps that render nothing, since the tests only look at the state of the app.
 * Import this after the fake browser, like anything that looks for a browser while it loads.
 */
export const { createApp } = createRenderer({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert() {},
  remove() {},
  setText() {},
  setElementText() {},
  patchProp() {},
  parentNode: () => null,
  nextSibling: () => null,
})
