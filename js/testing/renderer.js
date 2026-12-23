import { Window } from 'happy-dom'
import { createRenderer } from 'vue'

/**
 * Creates apps that render nothing, for the tests that only look at the state of the app.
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

const { document } = new Window()

/** The element that `createAppOnScreen()` apps mount to. */
export const screen = document.createElement('div')

/**
 * Creates apps that render into a document of their own, which the fake browser doesn't have.
 */
export const { createApp: createAppOnScreen } = createRenderer({
  createElement: (type) => document.createElement(type),
  createText: (text) => document.createTextNode(text),
  createComment: (text) => document.createComment(text),
  insert: (child, parent, anchor) => parent.insertBefore(child, anchor ?? null),
  remove: (child) => child.remove(),
  setText: (node, text) => {
    node.nodeValue = text
  },
  setElementText: (element, text) => {
    element.textContent = text
  },
  patchProp: (element, name, before, value) => element.setAttribute(name, value),
  parentNode: (node) => node.parentNode,
  nextSibling: (node) => node.nextSibling,
})
