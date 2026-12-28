const path = (name) => name === undefined ? '_modal.props' : `_modal.props.${name}`

/**
 * Get the path of a modal prop, of several, or of all without a name, as Inertia names them in partial visits and
 * in the `data` of its components, since the modal is a prop of the page behind it.
 *
 * @deprecated Write the full name, such as `'_modal.props.stats'`, or `'_modal.props'` for all props.
 */
export const modalData = (names) => Array.isArray(names) ? names.map(path) : path(names)
