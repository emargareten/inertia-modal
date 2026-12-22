/**
 * Loads other tasks for the page on the screen. With a task open, the modal stays open and
 * the page behind it changes.
 */
export const createTaskFilter = (router, onFiltered) => {
  let filters
  let timer
  let request
  let isCancelled = false

  const load = () => {
    clearTimeout(timer)
    // The answer to an earlier choice could arrive after this one.
    request?.cancel()
    isCancelled = false
    router.reload({
      // The URL of the modal doesn't have the filters of the page, so send all of them, also
      // the empty ones, instead of removing them from the URL.
      data: { ...filters, page: 1 },
      only: ['tasks', 'filters'],
      reset: ['tasks'],
      replace: true,
      onCancelToken: (token) => {
        request = token
      },
      onCancel: () => {
        isCancelled = true
      },
      onSuccess: () => {
        // Inertia remembers which page of the list comes next, also when the list starts over.
        router.remember(null, 'inertia:infinite-scroll-data:tasks')
        onFiltered()
      },
    })
  }

  // Inertia cancels the requests of a page when a task opens over it, since the URL changes.
  // The page is still there behind the task, so filter it now.
  const stopListening = router.on('success', () => {
    if (isCancelled) {
      load()
    }
  })

  return {
    filter(newFilters, wait = 0) {
      filters = newFilters
      clearTimeout(timer)
      timer = setTimeout(load, wait)
    },
    stop() {
      stopListening()
      clearTimeout(timer)
    },
  }
}
