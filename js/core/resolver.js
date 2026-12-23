let resolver

// The modal that loaded last.
let latest

/**
 * Set the callback that loads the component of a modal by its name, or else the fallback,
 * which also gets the page of the modal when that page isn't on the screen yet.
 */
export const setResolver = (callback, fallback) => {
  if (typeof (callback ?? fallback) !== 'function') {
    throw new Error('The resolve option of Inertia Modal has to be a function.')
  }

  resolver = callback ? (name) => callback(name) : fallback
}

const resolveComponent = async (name, page) => {
  if (!resolver) {
    throw new Error('Set up Inertia Modal first, with the `modal` plugin in Vue or `setupModal()` in React.')
  }

  const module = await resolver(name, page)

  return module.default || module
}

/**
 * Load the component of a modal. Every modal loads it again, since an app may choose it by
 * the page. The first call starts, and later ones for the same modal give the same result:
 * a `promise` of the component, and the `component` itself once it is there. A modal that
 * failed to load starts over, so one that failed before it rendered gets another try.
 */
export const loadModal = ({ key, component: name }, page) => {
  if (!latest || latest.key !== key || latest.name !== name) {
    const loading = { key, name, promise: resolveComponent(name, page) }

    loading.promise.then(
      (component) => {
        loading.component = component
      },
      () => {
        if (latest === loading) {
          latest = undefined
        }
      },
    )

    latest = loading
  }

  return latest
}

/**
 * Forget a modal that loaded, so that it loads again, such as after it crashed. The next
 * modal may have loaded since then, and stays.
 */
export const forgetModal = ({ key }) => {
  if (latest?.key === key) {
    latest = undefined
  }
}
