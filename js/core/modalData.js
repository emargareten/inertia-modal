const path = (name) => `_modal.props.${name}`

/**
 * Get the path of a modal prop, or of several, as Inertia names them in partial visits and
 * in the `data` of its components, since the modal is a prop of the page behind it.
 *
 * @example router.reload({ only: [modalData('stats')] })
 * @example <Deferred :data="modalData(['stats', 'history'])">
 */
export const modalData = (names) => Array.isArray(names) ? names.map(path) : path(names)
