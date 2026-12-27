import { awaitedURL } from './backdropLoader.js'
import { closeURLs } from './closeURLs.js'

const depthOf = (modal) => modal ? closeURLs(modal).length : 0

// What Inertia remembers itself, for the lists of the page.
const isOfInertia = (name) => name.startsWith('inertia:')

// What the last modal remembered. It may do that again while it animates out over the page.
let forgotten = []

/**
 * Forget what a modal remembered once it is gone, such as the input of `useForm('EditUser', …)`,
 * or the next modal with that name would start with it. Inertia keeps that with the history entry,
 * and a modal gets what the page behind it has there.
 *
 * `remembered` has the names that were there before the modal opened: of the page, and of every
 * modal beneath it, so that one that the user returns to gets its own back. A modal that was there
 * before the page behind it, such as one that was opened directly, has its `own` names instead.
 */
export const forgetModalState = (page, nextPage) => {
  const { _modal: modal } = page.props
  const { _modal: nextModal } = nextPage.props

  if (!modal && !nextModal) {
    // Another page may use the same names.
    forgotten = page.component === nextPage.component ? forgotten : []

    return
  }

  if (nextModal === modal) {
    return
  }

  const state = nextPage.rememberedState ?? window.history.state?.page?.rememberedState ?? {}
  const names = Object.keys(state).filter((name) => modal || !forgotten.includes(name))

  if (modal && nextModal && modal.key === nextModal.key) {
    const isPageNew = awaitedURL(page) && !awaitedURL(nextPage)
    // The new page may use the same names as the one that was there before.
    const { remembered, own } = isPageNew
      ? { own: names.filter((name) => !modal.remembered?.[0].includes(name)) }
      : modal

    nextPage.props._modal = { ...nextModal, remembered, own }

    return
  }

  const ofPage = names.filter((name) => !(modal?.own ?? names).includes(name))
  const beneath = Array.from({ length: depthOf(modal) }, (_, level) => modal.remembered?.[level] ?? ofPage)
  const levels = [...beneath, names]
  const [depth, nextDepth] = [beneath.length, depthOf(nextModal)]
  const kept = levels[nextDepth < depth ? nextDepth : nextDepth - 1]
  const isKept = (name) => isOfInertia(name) || kept.includes(name)

  forgotten = Object.keys(state).filter((name) => !isKept(name))

  // A page that starts from scratch has none.
  if (nextPage.rememberedState) {
    nextPage.rememberedState = Object.fromEntries(Object.entries(state).filter(([name]) => isKept(name)))
  }

  if (nextModal) {
    nextPage.props._modal = { ...nextModal, remembered: levels.slice(0, nextDepth) }
  }
}
