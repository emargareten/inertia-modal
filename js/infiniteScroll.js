import { toRaw } from 'vue'

/**
 * Closing a modal loads the page beneath it from scratch. Have `<InfiniteScroll>` start
 * over as well, or it would continue after the pages it had loaded before. The same goes
 * for what it remembers for when the user comes back to the history entry.
 */
export const restartInfiniteScroll = (currentPage, nextPage) => {
  for (const [name, scrollProp] of Object.entries(nextPage.scrollProps ?? {})) {
    // A partial response leaves out what it did not load again.
    if (scrollProp === toRaw(currentPage.scrollProps?.[name])) {
      continue
    }

    nextPage.scrollProps[name] = { ...scrollProp, reset: true }
    nextPage.rememberedState = Object.fromEntries(
      Object.entries(nextPage.rememberedState ?? {}).filter(([key]) =>
        key !== `inertia:infinite-scroll-data:${name}` && key !== `inertia:infinite-scroll-elements:${name}`),
    )
  }
}
