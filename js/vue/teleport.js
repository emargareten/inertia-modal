const isComment = (node, text) => node?.nodeType === 8 && node.data === text

/**
 * Take a modal with a `<Teleport>` out of the HTML of a server, so that it renders from scratch.
 * Returns whether there was one. The HTML only has the place of the teleport, since Inertia
 * leaves out what is in there. Vue expects that in the target though, such as the body, and most
 * versions then take whatever they find for it, such as the element of the whole app.
 *
 * `start` is where the HTML of Inertia's `App` starts, if the browser takes that over. It has a
 * comment in place of the page, and then the modal.
 */
export const dropTeleportedModal = (start) => {
  if (!isComment(start, '[') || !start.parentNode.innerHTML.includes('<!--teleport start--><!--teleport end-->')) {
    return false
  }

  const page = start.nextSibling
  let depth = 0

  // The modal may consist of several nodes itself, between the same comments.
  while (depth > 0 || !isComment(page.nextSibling, ']')) {
    depth += isComment(page.nextSibling, '[') - isComment(page.nextSibling, ']')
    page.nextSibling.remove()
  }

  page.after(document.createComment(''))

  return true
}
