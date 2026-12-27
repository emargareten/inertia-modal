// Tells that a visit closes the modal. The server answers with it to have the browser close the modal.
export const CLOSE_HEADER = 'X-Inertia-Modal-Close'

// Holds back the answer to a visit until a modal has animated out. It does not leave the browser.
export const HOLD_HEADER = 'X-Inertia-Modal-Hold'

// Has a modal close to the page behind it as it is. It does not leave the browser.
export const KEEP_HEADER = 'X-Inertia-Modal-Keep'

// Tells where to load props of the page behind the modal from. It does not leave the browser.
export const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop'

// Has a modal answer as if its URL was opened directly, with its own base URL. The server sends it
// back when the browser has to load such a modal in full.
export const DIRECT_HEADER = 'X-Inertia-Modal-Direct'

// What `<InfiniteScroll>` sends when it loads another page of a list.
export const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent'

// Has the modal on the screen open again when the next one closes, in any case that the app
// writes it in.
export const RETURN_HEADER = 'x-inertia-modal-return'

// Tells the server where the modal on the screen closes to, for when it has nothing left to show.
export const REDIRECT_HEADER = 'X-Inertia-Modal-Redirect'

// Tells visits apart. The browser sends it again when it follows a redirect.
export const VISIT_HEADER = 'X-Inertia-Modal-Visit'

// Tells that a visit loads the modal on the screen again.
export const RELOAD_HEADER = 'X-Inertia-Modal-Reload'
