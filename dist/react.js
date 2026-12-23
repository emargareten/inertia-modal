import { usePage, router, http } from '@inertiajs/react';
import { useSyncExternalStore, useRef, useLayoutEffect, createElement, Suspense, Component, useState, useEffect } from 'react';

const path = (name) => `modal.props.${name}`;

/**
 * Get the path of a modal prop, or of several, as Inertia names them in partial visits and
 * in the `data` of its components, since the modal is a prop of the page behind it.
 *
 * @example router.reload({ only: [modalData('stats')] })
 * @example <Deferred :data="modalData(['stats', 'history'])">
 */
const modalData = (names) => Array.isArray(names) ? names.map(path) : path(names);

let resolver;

// The modal that loaded last.
let latest;

/**
 * Set the callback that loads the component of a modal by its name, or else the fallback,
 * which also gets the page of the modal when that page isn't on the screen yet.
 */
const setResolver = (callback, fallback) => {
  if (typeof (callback ?? fallback) !== 'function') {
    throw new Error('The resolve option of Inertia Modal has to be a function.')
  }

  resolver = callback ? (name) => callback(name) : fallback;
};

const resolveComponent = async (name, page) => {
  if (!resolver) {
    throw new Error('Set up Inertia Modal first, with the `modal` plugin in Vue or `setupModal()` in React.')
  }

  const module = await resolver(name, page);

  return module.default || module
};

/**
 * Load the component of a modal. Every modal loads it again, since an app may choose it by
 * the page. The first call starts, and later ones for the same modal give the same result:
 * a `promise` of the component, and the `component` itself once it is there. A modal that
 * failed to load starts over, so one that failed before it rendered gets another try.
 */
const loadModal = ({ key, component: name }, page) => {
  if (!latest || latest.key !== key || latest.name !== name) {
    const loading = { key, name, promise: resolveComponent(name, page) };

    loading.promise.then(
      (component) => {
        loading.component = component;
      },
      () => {
        if (latest === loading) {
          latest = undefined;
        }
      },
    );

    latest = loading;
  }

  return latest
};

/**
 * Forget a modal that loaded, so that it loads again, such as after it crashed. The next
 * modal may have loaded since then, and stays.
 */
const forgetModal = ({ key }) => {
  if (latest?.key === key) {
    latest = undefined;
  }
};

let page;
const modalListeners = new Set();

/**
 * The page on the screen, or nothing before `setupModal()`. Inertia's React adapter only
 * gives the page through React context, so it comes from `<Modal>` as React renders it,
 * and from Inertia's events for pages without `<Modal>`.
 */
const currentPage = () => page;

/**
 * Call back when the modal of the page changes.
 */
const onModalChange = (callback) => {
  modalListeners.add(callback);
};

/**
 * Take the page that is on the screen now.
 */
const showsPage = (nextPage) => {
  const modalChanged = nextPage?.props?.modal !== page?.props?.modal;

  page = nextPage;

  if (modalChanged) {
    modalListeners.forEach((callback) => callback());
  }
};

/**
 * Take the page that `<Modal>` rendered. React renders copies of the page that Inertia
 * shows, for the first page and when flash data arrives, without what Inertia adds to it,
 * such as `initialDeferredProps`. A copy keeps the page that is already known.
 */
const rendersPage = (nextPage) => {
  if (nextPage.props !== page?.props) {
    showsPage(nextPage);
  }
};

/**
 * Follow the page through Inertia's events, which report the pages it shows: the first
 * one, visits, going back in the history, partial reloads and client-side visits. They
 * come after the page rendered, so `<Modal>` passes on the page sooner, where it is rendered.
 */
const followPages = (router) => {
  const follow = ({ detail }) => {
    if (detail.page) {
      showsPage(detail.page);
    }
  };

  router.on('navigate', follow);
  router.on('success', follow);
  router.on('clientVisit', follow);

  // A response with validation errors at the same URL gets no `navigate` or `success`.
  // Inertia 3.5 and later report its page with the `error` event.
  router.on('error', follow);
};

const comparable = (url) => {
  const { origin, pathname, searchParams } = new URL(url, window.location.href);

  searchParams.sort();

  return `${origin}${pathname}?${searchParams}`
};

/**
 * Compare two URLs regardless of their hash and the order of their parameters.
 */
const isSameURL = (url, otherURL) => comparable(url) === comparable(otherURL);

// What Inertia remembers about the props of a page.
const PAGE_METADATA = ['scrollProps', 'deferredProps', 'sharedProps', 'onceProps', 'rescuedProps'];

// What tells Inertia to merge the props of a partial response into those on the screen.
const MERGE_METADATA = ['mergeProps', 'prependProps', 'deepMergeProps', 'matchPropsOn'];

const isModalPath = (path) => typeof path === 'string' && (path === 'modal' || path.startsWith('modal.'));

/**
 * Metadata is a list of prop paths, or an object with such lists or with details
 * about a prop. The path of the prop is then the key or the `prop` of the details.
 */
const withoutModalPaths = (metadata) => {
  if (!metadata) {
    return metadata
  }

  if (Array.isArray(metadata)) {
    return metadata.filter((path) => !isModalPath(path))
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([key, value]) => !isModalPath(key) && !isModalPath(value.prop))
      .map(([key, value]) => [key, Array.isArray(value) ? withoutModalPaths(value) : value])
      .filter(([, value]) => value.length !== 0),
  )
};

const mergeMetadata = (current, incoming) => {
  if (!current || !incoming) {
    return incoming ?? current
  }

  if (Array.isArray(incoming)) {
    return [...new Set([...current, ...incoming])]
  }

  const merged = { ...current };

  for (const [key, value] of Object.entries(incoming)) {
    merged[key] = Array.isArray(value) ? mergeMetadata(current[key], value) : value;
  }

  return merged
};

const valueAt = (props, path) => path.split('.').reduce((value, key) => value?.[key], props);

/**
 * The deferred props of the page that did not arrive. Inertia drops the deferred props of
 * a page once a part of them has loaded, and cancels the requests for the rest when a modal
 * opens, so take them from the ones that the page had at first.
 */
const missingDeferredProps = (page) => {
  const groups = Object.entries(page.initialDeferredProps ?? page.deferredProps ?? {})
    .map(([group, paths]) => [group, paths.filter((path) => valueAt(page.props, path) === undefined
      && !page.rescuedProps?.includes(path))])
    .filter(([, paths]) => paths.length > 0);

  return groups.length > 0 ? Object.fromEntries(groups) : undefined
};

// Modals that replace another one, by their key, until their response is on the screen.
const newModals = new Map();

/**
 * Get the new modal that the page should have. Inertia merges the modal of a response into
 * the one on the screen when the visit asks for a part of the modal, such as with
 * `except: ['modal.props.history']`, which would mix up the props of both.
 */
const takeNewModal = (modal) => {
  const newModal = newModals.get(modal?.key);

  newModals.delete(modal?.key);

  return newModal
};

/**
 * Forget the new modals of responses that were never put on the screen.
 */
const forgetNewModals = () => newModals.clear();

const LEFT_OUT = Symbol('left out');

/**
 * Stands in for the modal in a response for another page while a modal is open. Inertia
 * keeps the props that a partial response leaves out, so it would keep the modal otherwise.
 * It remembers the URL of that page, which Inertia replaces when the visit keeps the URL.
 *
 * This is an array, since Inertia merges an object into the modal on the screen when the
 * visit asks for a part of the modal, such as with `except: ['modal.props.history']`.
 */
const leaveOutModal = (url) => Object.assign([], { [LEFT_OUT]: url });

/**
 * The URL of the page that left out the modal, when the value stands in for a modal.
 */
const leftOutBy = (modal) => modal?.[LEFT_OUT];

/**
 * The key changes with every modal, except when a response has validation errors or
 * leaves the key out. The component then tells whether it is still the same modal,
 * unless the response leaves it out as well.
 */
const isOtherModal = (current, modal) => Boolean(current && modal) && (
  (modal.key ?? current.key) !== current.key
  || (modal.component ?? current.component) !== current.component
);

/**
 * The URL of the page on the screen, not counting the modal over it. The server
 * renders the last close URL as the backdrop when the modal did not open over a
 * page that was already on the screen.
 */
const backdropURL = ({ url, props: { modal } }) => modal
  ? modal.backdropURL ?? modal.redirectStack?.at(-1) ?? modal.redirectURL
  : url;

/**
 * The URL that the modal closes to. A modal that closes to the page it opened over closes
 * to that page as it is now, which may have been loaded with other data while the modal
 * was open, such as a filter. Other close URLs, such as a previous modal or the base URL of
 * `forceBase()`, stay as they are.
 */
const closeURL = ({ redirectURL, backdropURL: onScreen, openedOver, forceBase }) => {
  return redirectURL && onScreen && openedOver && !forceBase && isSameURL(redirectURL, openedOver)
    ? new URL(onScreen, window.location.href).href
    : redirectURL
};

/**
 * Turn the response of a modal into the page on the screen with the modal over it.
 * Changes and returns the response.
 *
 * `reloadedURL` is the URL that the props of the page behind the modal were loaded from,
 * if the response has any. It has the data of the visit, such as a new filter.
 */
const applyBackdrop = (currentPage, response, reloadedURL) => {
  const { modal } = response.props;
  const currentModal = currentPage.props.modal;
  const opensOtherModal = isOtherModal(currentModal, modal);

  // The props of another modal replace those of the current one.
  if (opensOtherModal) {
    for (const key of MERGE_METADATA) {
      response[key] = withoutModalPaths(response[key]);
    }
  }

  if (modal || currentModal) {
    response.props.modal = {
      ...(modal ?? currentModal),
      backdropURL: reloadedURL ?? backdropURL(currentPage),
      // Where the first of the modals opened, to tell whether the page behind it changed.
      openedOver: currentModal?.openedOver ?? backdropURL(currentPage),
    };
  }

  if (opensOtherModal && modal.key) {
    newModals.set(modal.key, response.props.modal);
  }

  // The page may still list props of a modal that was closed by a partial visit.
  const replacesModal = opensOtherModal || !currentModal;

  // Inertia merges a partial response into the page on the screen by itself, except
  // for the shared props, which may be excluded from the responses of modals.
  if (!modal?.key) {
    response.sharedProps = mergeMetadata(currentPage.sharedProps, response.sharedProps);

    // Going to another URL cancels the requests for deferred props of the page, which the
    // response of a modal that opens with only some of its props does not bring back.
    if (replacesModal) {
      response.deferredProps = mergeMetadata(withoutModalPaths(missingDeferredProps(currentPage)), response.deferredProps);
    }

    return response
  }

  const currentMetadata = (key) => {
    const metadata = key === 'deferredProps' ? missingDeferredProps(currentPage) : currentPage[key];

    return replacesModal ? withoutModalPaths(metadata) : metadata
  };

  response.component = currentPage.component;
  response.props = { ...currentPage.props, ...response.props };

  for (const key of PAGE_METADATA) {
    response[key] = mergeMetadata(currentMetadata(key), response[key]);
  }

  // Inertia uses these to load the deferred props again when the user comes back to
  // a history entry. It takes them from the page on the screen when the response is
  // partial, such as with `only: ['modal']`, so add those of the modal there as well.
  if (currentPage.initialDeferredProps) {
    response.initialDeferredProps = mergeMetadata(currentMetadata('initialDeferredProps'), response.deferredProps);
    currentPage.initialDeferredProps = response.initialDeferredProps;
  }

  return response
};

const CLOSE_HEADER = 'X-Inertia-Modal-Close';

// Tells the server where to load the props of the page behind the modal from.
const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop';

// What `<InfiniteScroll>` sends when it loads another page of a list.
const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent';

const RETURN_HEADER = 'x-inertia-modal-return';
const REDIRECT_HEADER = 'X-Inertia-Modal-Redirect';
const STACK_HEADER = 'X-Inertia-Modal-Redirect-Stack';

// Servers limit the size of a header, commonly to 8 KB.
const MAX_REDIRECTS = 20;

const wantsReturn = (headers) => Object.entries(headers)
  .some(([name, value]) => name.toLowerCase() === RETURN_HEADER && value && value !== 'false');

/**
 * Put the current modal on top of the close URLs. A modal that is already among
 * them moves to the top, so that modals linking to each other do not pile up. The
 * last URL always stays, since it is the page beneath every modal.
 */
const stackModal = (currentURL, redirects) => {
  const beneath = redirects.slice(0, -1).filter((url) => url !== currentURL);
  const base = redirects.at(-1);

  return currentURL === base
    ? [...beneath, base]
    : [currentURL, ...beneath.slice(0, MAX_REDIRECTS - 2), base]
};

/**
 * The parameters with the page that `<InfiniteScroll>` asks for. The URL of the modal may
 * already have the same parameter with the same value, for a list in the modal itself.
 */
const scrollParameters = (visit, page) => visit.headers[MERGE_INTENT_HEADER]
  ? visit.only.map((name) => page.scrollProps?.[name]?.pageName)
  : [];

const isSame = (values, otherValues) => JSON.stringify(values) === JSON.stringify(otherValues);

/**
 * The URL to load the props of the page behind the modal from. Inertia requests these
 * from the URL of the modal, so apply the changes that the visit makes to its parameters
 * to the URL of the page, such as a new filter or the next page of `<InfiniteScroll>`.
 */
const urlOfBackdrop = (visit, page, currentURL) => {
  const url = new URL(backdropURL(page), currentURL);
  const current = new URL(currentURL);

  if (visit.url.pathname !== current.pathname) {
    return url.href
  }

  const pages = scrollParameters(visit, page);

  for (const name of new Set([...current.searchParams.keys(), ...visit.url.searchParams.keys()])) {
    const values = visit.url.searchParams.getAll(name);
    const currentValues = current.searchParams.getAll(name);
    const isUnchanged = isSame(values, currentValues) && !pages.includes(name);
    const isRemoved = values.length === 0;

    // A parameter that is removed can also be one of the modal itself, which the page does
    // not have or has with another value.
    if (isUnchanged || (isRemoved && !isSame(url.searchParams.getAll(name), currentValues))) {
      continue
    }

    url.searchParams.delete(name);
    values.forEach((value) => url.searchParams.append(name, value));
  }

  return url.href
};

/**
 * Whether the visit loads the modal again, like `router.reload()` and polling do. As
 * with any page, the modal then keeps its state, such as the input of a form.
 */
const reloadsModal = (visit, currentURL) => visit.async
  && visit.method === 'get'
  && visit.preserveState === true
  && visit.url.pathname === new URL(currentURL).pathname;

/**
 * Build the headers that tell the server about the page and modal a visit is made from.
 * Returns a new object, since the visit shares its headers with the options of the caller.
 *
 * `redirectURL` is where the modal goes when it closes, `redirectStack` holds the
 * close URLs of the modals beneath it (nearest first).
 */
const modalHeaders = (visit, page, currentURL) => {
  const headers = { ...visit.headers };
  // There is no page yet when the app prefetches a page before it mounts.
  const modal = page?.props?.modal;
  const [locationURL] = currentURL.split('#');

  if (!modal?.redirectURL) {
    // The server cannot rely on the referer, which an application may limit to the domain.
    return { [REDIRECT_HEADER]: locationURL, ...headers }
  }

  let redirects = [modal.redirectURL, ...(modal.redirectStack ?? [])]
    // Headers only support a few characters, while a URL may not be encoded yet.
    .map((url) => new URL(url, currentURL).href);

  if (headers[CLOSE_HEADER] && redirects.length > 1) {
    // Closing to the modal beneath: hand it back its own close URL.
    redirects = redirects.slice(1);
  } else if (wantsReturn(headers)) {
    redirects = stackModal(locationURL, redirects);
  }

  const [redirectURL, ...redirectStack] = redirects;

  headers['X-Inertia-Modal-Key'] = modal.key;
  headers['X-Inertia-Modal-URL'] = locationURL;
  headers[REDIRECT_HEADER] = redirectURL;

  if (redirectStack.length > 0) {
    headers[STACK_HEADER] = JSON.stringify(redirectStack);
  } else {
    delete headers[STACK_HEADER];
  }

  if (reloadsModal(visit, currentURL)) {
    headers['X-Inertia-Modal-Reload'] = 'true';
  }

  // These are what makes a visit partial for Inertia.
  if (visit.only.length > 0 || visit.except.length > 0 || visit.reset.length > 0) {
    headers[BACKDROP_HEADER] ??= urlOfBackdrop(visit, page, currentURL);
  }

  return headers
};

const STORAGE_KEY = 'inertia-modal-entries';
const POPSTATE_TIMEOUT = 1000;

// Browsers call the popstate listeners of the window in the order they were added.
// Adding this one while the module loads puts it ahead of Inertia's listener, which
// is added when the app mounts.
let onPopstate;

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => onPopstate?.(event), true);
}

// Tells which pages are in the history of the browser (Navigation API).
const canReadHistory = () => Boolean(window.navigation?.currentEntry);

// The keys of the history entries that show a modal. Kept in the session storage,
// since history entries outlive a page refresh.
const readModalEntries = () => {
  try {
    return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)) || []
  } catch {
    return []
  }
};

const writeModalEntries = (keys) => {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Without storage, only the entry right before the modal can be recognized.
  }
};

/**
 * Remember whether the current history entry shows a modal.
 */
const trackEntry = (hasModal) => {
  if (!canReadHistory()) {
    return
  }

  const { key } = window.navigation.currentEntry;
  const tracked = readModalEntries();

  if (tracked.includes(key) === hasModal) {
    return
  }

  const existing = window.navigation.entries().map((entry) => entry.key);
  const others = tracked.filter((other) => other !== key && existing.includes(other));

  writeModalEntries(hasModal ? [...others, key] : others);
};

/**
 * Find the history entry of the given URL beneath the current one, looking past
 * other modals only.
 */
const entryBeneath = (url) => {
  const { index } = window.navigation.currentEntry;
  const entries = window.navigation.entries();
  const modalEntries = readModalEntries();

  for (let i = index - 1; i >= 0 && entries[i].sameDocument; i--) {
    if (isSameURL(entries[i].url, url)) {
      return entries[i]
    }

    if (!modalEntries.includes(entries[i].key)) {
      return
    }
  }
};

/**
 * Go back to an entry and let it show the page that is already on the screen,
 * instead of having Inertia restore the page it stored there before. When the
 * browser does not go back, the history is left as it is.
 */
const carryPageTo = async (entry) => {
  const { state } = window.history;
  const url = window.location.href;

  const popstate = new Promise((resolve) => {
    onPopstate = (event) => {
      event.stopImmediatePropagation();
      resolve();
    };
  });

  // Unlike `history.go()`, this never steps through the history of an iframe.
  const { committed, finished } = window.navigation.traverseTo(entry.key);

  finished.catch(() => {});

  // The popstate event may follow some time after the navigation is committed. Do not
  // wait for it forever, since Inertia handles no other response in the meantime.
  await Promise.race([
    popstate,
    committed.then(() => new Promise((resolve) => setTimeout(resolve, POPSTATE_TIMEOUT)), () => {}),
  ]);

  onPopstate = undefined;

  if (window.navigation.currentEntry.key === entry.key) {
    window.history.replaceState(state, '', url);
  }
};

/**
 * Extend the options of a visit that closes the modal, so that it also drops the
 * modal from the browser history. The visit takes the place of the modal, and then
 * moves to the history entry the modal was opened from, if it leads back there.
 *
 * `url` is where the visit goes, and `openedFrom` the URL of the entry beneath, which may
 * show the same page without the data that was loaded while the modal was open.
 */
const dropModal = (url, options, openedFrom = url) => {
  if (options.replace === false || !canReadHistory()) {
    return options
  }

  const { key: modalKey, url: modalURL } = window.navigation.currentEntry;
  const entry = entryBeneath(openedFrom);
  let page;

  const leaveModal = async () => {
    const { currentEntry } = window.navigation;

    if (isSameURL(currentEntry.url, modalURL)) {
      return
    }

    if (entry && currentEntry.key === modalKey && isSameURL(currentEntry.url, url)) {
      await carryPageTo(entry);
    }

    // Inertia does not report visits that replace the current history entry, while
    // closing a modal does lead to another page.
    document.dispatchEvent(new CustomEvent('inertia:navigate', { detail: { page, type: 'visit' } }));
  };

  // Inertia waits for these callbacks before it handles another response.
  const afterLeaving = (callback) => async (result) => {
    await leaveModal();

    return callback?.(result)
  };

  return {
    ...options,
    replace: true,
    onBeforeUpdate: (response) => {
      page = response;

      return options.onBeforeUpdate?.(response)
    },
    onSuccess: afterLeaving(options.onSuccess),
    onError: afterLeaving(options.onError),
  }
};

/**
 * Decide when the modal of the page shows, apart from how a framework renders it. The
 * framework calls `update()` whenever the modal of the page changes.
 *
 * - `router`: Inertia's router, as the adapter of the framework exports it.
 * - `modal()`: the modal of the page.
 * - `render(modal)`: render the modal, or nothing for `null`.
 * - `show(visible)`: show or hide the modal that is rendered, such as with a transition.
 * - `afterRender(callback)`: run the callback once the framework rendered the modal.
 */
const createModalController = ({ router, modal, render, show, afterRender }) => {
  let closedKey;

  const isClosed = () => closedKey !== undefined && closedKey === modal()?.key;

  const close = () => {
    closedKey = modal()?.key;
    show(false);
  };

  const update = () => {
    const current = modal();

    if (!current?.component) {
      return close()
    }

    // A response may still change the props of a modal that is closing.
    if (isClosed()) {
      return
    }

    closedKey = undefined;
    render(current);
    afterRender(() => show(Boolean(modal()) && !isClosed()));
  };

  /**
   * Open a modal again that could not be closed, if it is still there.
   */
  const reopen = (key) => {
    if (modal()?.key === key) {
      closedKey = undefined;
      update();
    }
  };

  /**
   * Run the callback after the visit that interrupted another one.
   */
  const afterInterruption = (callback) => {
    const stopListening = router.on('finish', ({ detail: { visit } }) => {
      // Async visits, such as polling, do not interrupt others.
      if (!visit.async && !visit.interrupted) {
        stopListening();
        callback();
      }
    });
  };

  /**
   * Visit the close URL of the modal, or the page behind it when that was loaded with other
   * data while the modal was open, and drop the modal from the browser history,
   * so that going back does not open it again. Pass `replace: false` to keep it.
   *
   * The modal stays open when the visit is cancelled, and opens again when it fails.
   *
   * @param {import('@inertiajs/core').VisitOptions} options
   */
  const redirect = (options = {}) => {
    const current = modal();
    const { key, redirectURL } = current ?? {};
    const url = current && closeURL(current);

    if (!url) {
      return render(null)
    }

    let before;
    const stopListening = router.on('before', (event) => {
      before = event;
    });

    router.visit(url, dropModal(url, {
      ...options,
      headers: { ...options.headers, [CLOSE_HEADER]: 'true' },
      onFinish: (visit) => {
        visit.interrupted ? afterInterruption(() => reopen(key)) : reopen(key);

        return options.onFinish?.(visit)
      },
    }, redirectURL));

    stopListening();

    // Inertia fires no event when the `onBefore` callback cancels the visit.
    if (!before || before.defaultPrevented) {
      return reopen(key)
    }

    closedKey = key;
    render(null);
  };

  return { update, close, redirect }
};

// The modal to render, whether it shows, and how often a modal was rendered. Only changes
// in the browser, since the controller only runs from the layout effects of `<Modal>` and
// from changes of the page, which a server doesn't follow.
let state = { modal: null, show: false, renders: 0 };
const listeners = new Set();

const setState = (changes) => {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
};

const controller = createModalController({
  router,
  modal: () => currentPage()?.props?.modal,
  render: (modal) => setState(modal ? { modal, renders: state.renders + 1 } : { modal }),
  show: (visible) => setState({ show: visible }),
  // React renders the modal right after the layout effect that changed it.
  afterRender: (callback) => setTimeout(callback),
});

// `<Modal>` updates the modal as it renders a page. A page without `<Modal>`, such as one
// with another layout, still closes the modal, like it does in Vue.
onModalChange(() => {
  if (!currentPage()?.props?.modal) {
    controller.update();
  }
});

const subscribe = (listener) => {
  listeners.add(listener);

  return () => listeners.delete(listener)
};

const snapshot = () => state;

const useModalState = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/**
 * The modal on the screen: whether it shows, the props of the modal of the page, and how to
 * close it. `close()` hides it, such as for a transition, and `redirect()` visits the URL it
 * closes to. The props come from the page that React renders, like in Vue, so they are the
 * same on the server, and follow every page.
 */
const useModal = () => {
  const { show } = useModalState();
  const page = usePage();

  return { show, props: page.props.modal?.props, close: controller.close, redirect: controller.redirect }
};

/**
 * Renders a modal once its component is there. With `lazy()`, React would wait 300 ms before
 * it shows a component that it had to load.
 */
const LoadedModal = ({ modal, props }) => {
  const [loading] = useState(() => loadModal(modal));
  const [error, setError] = useState();
  const [, setLoaded] = useState(Boolean(loading.component));

  useEffect(() => {
    loading.promise.then(() => setLoaded(true), setError);
  }, [loading]);

  if (error) {
    throw error
  }

  // The fixed key keeps the modal mounted when it has a prop named `key` that changes.
  return loading.component ? createElement(loading.component, { ...props, key: 'modal' }) : null
};

/**
 * Keeps an error of the modal, such as a component that failed to load after a deploy,
 * from taking down the page behind it. React reports the error. When the page brings the
 * modal again, such as when going back to it in the history, its component loads again.
 */
class ModalBoundary extends Component {
  state = { failed: false, renders: this.props.renders }

  static getDerivedStateFromProps({ renders }, state) {
    return renders === state.renders ? null : { failed: false, renders }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    forgetModal(this.props.modal);
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Renders the modal of the page. It has to be inside Inertia's app, such as in a layout,
 * since modals use the page through React context, like `usePage()` and `<Deferred>` do.
 */
const Modal = () => {
  const page = usePage();
  const { modal, renders } = useModalState();

  // The modal this `<Modal>` showed while the page had it. Suspense and Activity keep it
  // while they hide the layout for a moment, like the rest of the state of the layout.
  const shown = useRef();

  // A server renders pages of many users, who must not see each other's modals. Layout
  // effects only run in the browser, so the modal only shows there.
  useLayoutEffect(() => {
    rendersPage(page);
  }, [page]);

  useLayoutEffect(() => {
    controller.update();
  }, [page.props.modal]);

  useLayoutEffect(() => {
    if (modal && page.props.modal?.key === modal.key) {
      shown.current = modal.key;
    }
  });

  // React renders a new page before the layout effect above takes up its modal. Until then,
  // render no modal, rather than the previous one with the props of the new page. A modal
  // that the page no longer has only stays while it leaves, in the `<Modal>` that showed it,
  // so that a `<Modal>` in another layout doesn't mount it again.
  const onPage = page.props.modal;

  if (!modal || (onPage ? onPage.key !== modal.key : shown.current !== modal.key)) {
    return null
  }

  // Take the props from the page, so that new ones arrive at the same time as in `usePage()`
  // and `<Deferred>`. The modal above only has them after the layout effect.
  const { props } = onPage ?? modal;

  // A new key for every modal, so that it starts with a fresh state. Suspense keeps a modal
  // that waits for something itself from hiding the page.
  return createElement(
    ModalBoundary,
    { key: modal.key, modal, renders },
    createElement(
      Suspense,
      { fallback: null },
      createElement(LoadedModal, { key: modal.component, modal, props }),
    ),
  )
};

/**
 * Whether the page behind the modal stays on the screen, because a modal opens
 * over it or because the modal closes and leads back to it.
 */
const keepsCurrentPage = (page, current) => {
  const { modal } = page.props;

  // A modal only has a backdrop URL when it is shown over the page on the screen.
  if (modal && leftOutBy(modal) === undefined) {
    return Boolean(modal.backdropURL)
  }

  return Boolean(current?.props.modal)
    && page.component === current.component
    && isSameURL(page.url, backdropURL(current))
};

/**
 * Inertia carries the remembered state over whenever `preserveState` is set, before it asks
 * the function for the answer. Forget that state when the page starts from scratch after all.
 */
const preserveStateWhen = (condition) => (page) => {
  const preserve = condition(page);

  if (!preserve) {
    delete page.rememberedState;
  }

  return preserve
};

const hasErrors = (page) => Object.keys(page.props.errors ?? {}).length > 0;

/**
 * Keep the scroll position and state of the page behind a modal when a visit opens
 * or closes the modal. Other options than Inertia's default are left alone.
 *
 * `currentPage()` gives the page on the screen.
 */
const preserveByDefault = (visit, currentPage) => {
  const { preserveScroll, preserveState } = visit;

  if (preserveScroll === false) {
    visit.preserveScroll = (page) => keepsCurrentPage(page, currentPage());
  }

  if (preserveState === false) {
    visit.preserveState = preserveStateWhen((page) => keepsCurrentPage(page, currentPage()));
  } else if (currentPage()?.props.modal && (preserveState === 'errors' || typeof preserveState === 'function')) {
    visit.preserveState = preserveStateWhen(preserveState === 'errors' ? hasErrors : preserveState);
  }
};

const dataKey = (name) => `inertia:infinite-scroll-data:${name}`;
const elementsKey = (name) => `inertia:infinite-scroll-elements:${name}`;

// Otherwise an app that keeps changing a list, such as a busy chat, would keep loading it.
const MAX_RESTARTS = 3;

// Otherwise a server that keeps sending the same items would be asked for the next page forever.
const MAX_REPEATS = 3;

const setValueAt = (props, path, value) => {
  const [key, ...rest] = path.split('.');

  rest.length > 0 ? setValueAt(props[key], rest.join('.'), value) : props[key] = value;
};

/**
 * The path of the items of a list. The server lists it as a prop to merge, such as
 * `users.data` for `users`.
 */
const itemsPath = (page, name) => [...page.mergeProps ?? [], ...page.prependProps ?? []]
  .find((path) => path === name || path.startsWith(`${name}.`));

const itemsAt = (page, path) => valueAt(page.props, path) ?? [];

const isSameList = (items, otherItems) => items.length === otherItems.length
  && items.every((item, index) => item === otherItems[index]);

/**
 * Tells pages apart, not counting the modal over them.
 */
const pageId = (page) => {
  const { pathname } = new URL(leftOutBy(page.props.modal) ?? backdropURL(page), window.location.href);

  return JSON.stringify([page.component, pathname])
};

/**
 * Tells the lists of a page apart by the rest of its URL, such as a filter, in any order,
 * since the server may sort the parameters. The URL may also have the pages that are on the
 * screen, which `<InfiniteScroll>` changes while the user scrolls.
 */
const listId = (page, scrollProps) => {
  const url = new URL(backdropURL(page), window.location.href);

  Object.values(scrollProps).forEach(({ pageName }) => url.searchParams.delete(pageName));
  url.searchParams.sort();

  return JSON.stringify([page.component, url.pathname, url.search])
};

/**
 * Have `<InfiniteScroll>` start over from the response, or it would continue after the
 * pages it had loaded before. The same goes for what it remembers for when the user comes
 * back to the history entry.
 */
const startOver = (nextPage, name) => {
  nextPage.scrollProps[name] = { ...nextPage.scrollProps[name], reset: true };
  nextPage.rememberedState = Object.fromEntries(
    Object.entries(nextPage.rememberedState ?? {}).filter(([key]) => key !== dataKey(name) && key !== elementsKey(name)),
  );
};

const keepList = (page, nextPage, name) => {
  setValueAt(nextPage.props, name, valueAt(page.props, name));
  nextPage.scrollProps[name] = page.scrollProps[name];
};

/**
 * Whether Inertia added the items of a response to those on the screen. Only then are any of
 * the same objects still there. Plain values can also be on another page of the list, but
 * not all of them.
 */
const isAddedTo = (shown, items) => {
  const present = new Set(items);
  const isObject = (item) => typeof item === 'object' && item !== null;

  return shown.some((item) => isObject(item) && present.has(item))
    || (shown.length > 0 && shown.every((item) => present.has(item)))
};

/**
 * The side of the list on the screen that the fresh one still misses. The page before the
 * first one tells where the list starts. Where it ends follows from the number of items,
 * since cursors change with the items.
 */
const missingSide = ({ items, scrollProp, repeats }, page, { name, path }) => {
  if (items.length >= itemsAt(page, path).length || repeats >= MAX_REPEATS) {
    return
  }

  if (scrollProp.previousPage && scrollProp.previousPage !== page.scrollProps?.[name]?.previousPage) {
    return 'previousPage'
  }

  return scrollProp.nextPage ? 'nextPage' : undefined
};

/**
 * Add the items of a page to a list like Inertia does. With `matchOn()`, an item that is
 * already in the list is replaced by the newer one. Items without the property are never
 * the same.
 */
const mergeItems = (items, incoming, side, matchOn) => {
  const idOf = (item) => item?.[matchOn];
  const isIn = (ids, item) => idOf(item) !== undefined && ids.has(idOf(item));
  const newer = new Map(incoming.map((item) => [idOf(item), item]));

  if (side === 'previousPage') {
    return [...incoming, ...items.filter((item) => !isIn(newer, item))]
  }

  const known = new Set(items.map(idOf));

  return [
    ...items.map((item) => isIn(newer, item) ? newer.get(idOf(item)) : item),
    ...incoming.filter((item) => !isIn(known, item)),
  ]
};

/**
 * The fresh list together with the page of it that a response has.
 */
const addPage = ({ fresh, name, path, matchOn }, side, response) => {
  const incoming = itemsAt(response, path);
  const scrollProp = response.scrollProps[name];

  if (!fresh) {
    return { items: incoming, scrollProp }
  }

  const items = mergeItems(fresh.items, incoming, side, matchOn);

  return {
    items,
    // The response tells what comes before and after its own page of the list. An empty page
    // is the end of the list, whatever the server says comes after it.
    scrollProp: {
      ...fresh.scrollProp,
      currentPage: scrollProp.currentPage,
      [side]: incoming.length > 0 ? scrollProp[side] : null,
    },
    // How many pages in a row only had items that are already in the list, which happens when
    // the items move to a later page in between.
    repeats: items.length > fresh.items.length ? 0 : (fresh.repeats ?? 0) + 1,
  }
};

const showList = ({ name, path }, { items, scrollProp }, nextPage) => {
  const { previousPage, nextPage: following, currentPage } = scrollProp;

  setValueAt(nextPage.props, path, items);
  nextPage.scrollProps[name] = { ...scrollProp, reset: true };
  nextPage.rememberedState = {
    ...nextPage.rememberedState,
    [dataKey(name)]: { previousPage, nextPage: following, lastLoadedPage: currentPage, requestCount: 0 },
  };
};

/**
 * What it takes to load the whole list again, starting with the page of it that the
 * response has, or nothing when there is no other page to load.
 */
const planRefresh = (page, nextPage, name) => {
  const path = itemsPath(nextPage, name);
  const scrollProp = nextPage.scrollProps[name];

  // Inertia only carries the remembered state over when the page keeps its state. A page that
  // starts from scratch only needs the first page of its lists.
  if (!path || !Array.isArray(valueAt(nextPage.props, path)) || !page.scrollProps?.[name] || !nextPage.rememberedState
    || listId(page, nextPage.scrollProps) !== listId(nextPage, nextPage.scrollProps)) {
    return
  }

  // The property that `matchOn()` tells items apart by, such as `users.data.id`.
  const matchOn = nextPage.matchPropsOn?.find((match) => match.slice(0, match.lastIndexOf('.')) === path);

  const refresh = {
    name,
    path,
    matchOn: matchOn?.slice(path.length + 1),
    pageId: pageId(nextPage),
    pageName: scrollProp.pageName,
    firstPage: scrollProp.currentPage,
    fresh: { items: valueAt(nextPage.props, path), scrollProp },
    // The items on the screen, to tell when the app changes them.
    shown: itemsAt(page, path),
    restarts: 0,
  };

  return missingSide(refresh.fresh, page, refresh) && refresh
};

/**
 * Closing a modal loads the page beneath it again, which only brings one page of a list
 * with `<InfiniteScroll>`. This keeps the whole list on the screen, loads its other pages
 * again as well, and then shows the fresh list at once.
 */
const createInfiniteScroll = ({ router, page: currentPage }) => {
  // The lists that are loading again, by the name of their prop.
  const refreshes = new Map();

  // How many pages `<InfiniteScroll>` is loading, by the name of the list.
  const scrolling = new Map();

  const countScrolling = (visit, change) => {
    if (visit.headers[MERGE_INTENT_HEADER]) {
      visit.only.forEach((name) => scrolling.set(name, (scrolling.get(name) ?? 0) + change));
    }
  };

  /**
   * Whether `<InfiniteScroll>` can start over with the fresh list. While it is loading a page,
   * it would forget about that and load the page twice. While the page has validation errors,
   * it would not notice the new list, since Inertia then fires no `success` event.
   */
  const canStartOver = (name, page) => !scrolling.get(name) && !hasErrors(page);

  // Another modal over the list may have closed since, or the user may have left the page.
  const isWanted = (refresh) => refreshes.get(refresh.name) === refresh && pageId(currentPage()) === refresh.pageId;

  const forget = (refresh) => {
    if (refreshes.get(refresh.name) === refresh) {
      refreshes.delete(refresh.name);
    }
  };

  /**
   * Start again when the app changed the list on the screen, such as with `replaceProp()`,
   * since the items that were loaded before may be older than that.
   */
  const restartWhenChanged = (refresh) => {
    const items = itemsAt(currentPage(), refresh.path);

    if (isSameList(items, refresh.shown)) {
      return false
    }

    refresh.shown = items;
    refresh.fresh = undefined;

    if (++refresh.restarts > MAX_RESTARTS) {
      forget(refresh);
    }

    return true
  };

  /**
   * Take a response with a page of the list, before it is on the screen. The list on the
   * screen stays until the fresh one is complete.
   */
  const receive = (refresh, side, nextPage) => {
    const { name } = refresh;
    const page = currentPage();

    if (isWanted(refresh) && !restartWhenChanged(refresh)) {
      const fresh = addPage(refresh, side, nextPage);

      if (missingSide(fresh, page, refresh)) {
        refresh.fresh = fresh;
      } else if (canStartOver(name, nextPage)) {
        forget(refresh);

        return showList(refresh, fresh, nextPage)
      }

      // Otherwise load this page again later, so that the fresh list also gets the page that
      // `<InfiniteScroll>` adds in the meantime.
    }

    if (page.scrollProps?.[name]) {
      keepList(page, nextPage, name);
    }
  };

  /**
   * Where to load a page of the list from when another modal is open by now. The URL of that
   * modal may have the same parameter for its own page.
   */
  const backdropHeaders = (pageName, value) => {
    const page = currentPage();

    if (!page.props.modal) {
      return {}
    }

    const url = new URL(backdropURL(page), window.location.href);

    url.searchParams.set(pageName, value);

    return { [BACKDROP_HEADER]: url.href }
  };

  const load = (refresh) => {
    const { name, pageName, firstPage } = refresh;
    const side = refresh.fresh && missingSide(refresh.fresh, currentPage(), refresh);
    const url = window.location.href;
    let started = false;
    let received = false;

    if (!side) {
      refresh.fresh = undefined;
    }

    const pageToLoad = side ? refresh.fresh.scrollProp[side] : firstPage;

    refresh.isLoading = true;

    router.reload({
      data: { [pageName]: pageToLoad },
      headers: backdropHeaders(pageName, pageToLoad),
      only: [name],
      reset: [name],
      replace: true,
      preserveErrors: true,
      // Keeps the flash data of the page, without firing its event again.
      deferredProps: true,
      onStart: () => {
        started = true;
      },
      onBeforeUpdate: (nextPage) => {
        const page = currentPage();

        // The server may respond with another page, such as an error or a login page.
        if (pageId(nextPage) !== pageId(page)) {
          return forget(refresh)
        }

        // The URL stays the same. `preserveUrl` does that as well, but Inertia then leaves the
        // browser history alone, and going back to this page would show the old list.
        nextPage.url = page.url;

        // The response has no list.
        if (nextPage.scrollProps?.[name] === page.scrollProps?.[name]) {
          return forget(refresh)
        }

        receive(refresh, side, nextPage);
        received = true;
      },
      onFinish: ({ cancelled }) => {
        refresh.isLoading = false;

        // Inertia ignores the response when another modal opened in the meantime.
        if (received || window.location.href !== url) {
          continueLoading(refresh);
        } else if (!cancelled) {
          forget(refresh);
        }
      },
    });

    // The app refused the visit, such as with a `before` listener. Inertia reports nothing
    // then, so try again after the next visit.
    if (!started) {
      refresh.isLoading = false;
    }
  };

  const continueLoading = (refresh) => {
    if (!isWanted(refresh)) {
      return forget(refresh)
    }

    if (canStartOver(refresh.name, currentPage())) {
      load(refresh);
    }
  };

  router.on('start', ({ detail: { visit } }) => countScrolling(visit, 1));

  // Starts once the modal has closed. Another visit cancels the request for a list, such as
  // one that opens the next modal, so this also carries on after that visit.
  router.on('finish', ({ detail: { visit } }) => {
    countScrolling(visit, -1);

    for (const refresh of [...refreshes.values()]) {
      if (!refresh.isLoading) {
        continueLoading(refresh);
      }
    }
  });

  const closeModal = (page, nextPage, name) => {
    const refresh = planRefresh(page, nextPage, name);

    if (refresh) {
      refreshes.set(name, refresh);
      keepList(page, nextPage, name);
    } else {
      refreshes.delete(name);
      startOver(nextPage, name);
    }
  };

  /**
   * Follow a response that has a list. When it adds a page to the list on the screen, the
   * metadata only tells what comes before and after that page. Have it tell that of the whole
   * list instead.
   */
  const followList = (page, nextPage, name) => {
    const path = itemsPath(nextPage, name);
    const shown = path ? itemsAt(page, path) : [];
    const items = path ? itemsAt(nextPage, path) : [];
    const refresh = refreshes.get(name);

    // The response replaces the list, such as with a filter.
    if (!page.scrollProps?.[name] || !isAddedTo(shown, items)) {
      refreshes.delete(name);

      return
    }

    const { previousPage, nextPage: following } = page.scrollProps[name];

    nextPage.scrollProps[name] = {
      ...nextPage.scrollProps[name],
      ...(nextPage.prependProps?.includes(path) ? { nextPage: following } : { previousPage }),
    };

    if (refresh && isSameList(shown, refresh.shown)) {
      refresh.shown = items;
    }
  };

  return {
    /**
     * Prepare the lists of a page before it is on the screen. `closesModal` tells whether it
     * takes the place of a modal.
     */
    update(page, nextPage, closesModal) {
      for (const [name, scrollProp] of Object.entries(nextPage.scrollProps ?? {})) {
        const shown = page.scrollProps?.[name];

        // A partial response leaves out what it did not load again.
        if (scrollProp !== shown) {
          closesModal ? closeModal(page, nextPage, name) : followList(page, nextPage, name);
        }

        // A list starts over once, not with every response that comes after. With validation
        // errors, `<InfiniteScroll>` did not notice yet that it should.
        if (shown?.reset && nextPage.scrollProps[name] === shown && !hasErrors(page)) {
          nextPage.scrollProps[name] = { ...shown, reset: false };
        }
      }
    },
  }
};

let visits = [];

/**
 * Remember a visit that prefetched a modal. Inertia finds the cached response by the
 * options of the visit, of which the callbacks are the ones of the prefetch itself.
 */
const rememberPrefetched = ({ response, visit }) => {
  if ('x-inertia-modal' in response.headers) {
    visits.push(Object.fromEntries(Object.entries(visit).filter(([, value]) => typeof value !== 'function')));
  }
};

/**
 * Drop the prefetched modals when the page changes. They include the page they open
 * over, and would bring back its old props.
 */
const flushModals = (router) => {
  for (const visit of visits) {
    router.flush(visit.url.href, visit);
  }

  visits = [];
};

const parse = (data) => typeof data === 'string' ? JSON.parse(data) : data;

/**
 * Give an object a property that gets its value when it is first read.
 */
const defineLazily = (object, name, getValue) => {
  const define = (descriptor) => Object.defineProperty(object, name, {
    ...descriptor, configurable: true, enumerable: true,
  });
  const set = (value) => define({ value, writable: true });

  define({ get: () => set(getValue())[name], set });
};

/**
 * Hook into Inertia's visits, so that a modal opens over the page on the screen and
 * closes back to it. The framework adapter passes:
 *
 * - `router` and `http`: Inertia's router and HTTP client, as the adapter exports them.
 * - `page()`: the whole page on the screen, without the reactivity of the framework, or
 *   nothing before the app mounts.
 * - `onModalChange(callback)`: call back when the modal of the page changes, also on a
 *   visit that replaces the history entry, for which Inertia fires no event.
 */
const followVisits = ({ router, http, page: currentPage, onModalChange }) => {
  const infiniteScroll = createInfiniteScroll({ router, page: currentPage });
  const track = () => trackEntry(Boolean(currentPage()?.props.modal?.component));

  router.on('before', ({ detail: { visit } }) => {
    visit.headers = modalHeaders(visit, currentPage(), window.location.href);

    preserveByDefault(visit, currentPage);
  });

  http.onResponse((response) => {
    const page = currentPage();

    if ('x-inertia-modal' in response.headers) {
      const { data } = response;

      // Inertia shows one response after the other, and reads this one when it is its turn.
      // The page behind the modal may have changed by then, such as a list that got longer.
      // When it is another page by then, Inertia drops a late response by its old component.
      defineLazily(response, 'data', () => {
        const latest = currentPage();
        const backdrop = page && page.component !== latest.component ? page : latest;

        return applyBackdrop(backdrop, parse(data), response.headers['x-inertia-modal-backdrop'])
      });
      response.headers['x-inertia'] = 'true';
    } else if ('x-inertia' in response.headers && page?.props.modal) {
      response.data = parse(response.data);
      response.data.props.modal ??= leaveOutModal(response.data.url);
    }

    return response
  });

  router.on('beforeUpdate', ({ detail: { page: nextPage } }) => {
    const page = currentPage();
    const newModal = takeNewModal(nextPage.props.modal);

    if (newModal) {
      nextPage.props.modal = newModal;
    }

    // A visit may load a part of another page, such as the page behind the modal, while it
    // stays at the URL of the modal. The modal is then still open.
    const leftOutAt = leftOutBy(nextPage.props.modal);

    if (leftOutAt !== undefined) {
      const staysOpen = nextPage.url === page.url && !isSameURL(leftOutAt, page.url)
        && nextPage.component === page.component;

      nextPage.props.modal = staysOpen ? page.props.modal : null;
    }

    infiniteScroll.update(page, nextPage, Boolean(page.props.modal && !nextPage.props.modal));

    // Like on any page, later reloads only keep the data of a visit when it became a part
    // of the current URL. `<InfiniteScroll>` leaves the URL alone, for example.
    if (nextPage.props.modal?.backdropURL && nextPage.url === page.url) {
      nextPage.props.modal.backdropURL = backdropURL(page);
    }

    // Inertia loads the component of the page now, before it shows the page. Loading the one
    // of the modal at the same time shows them together.
    if (nextPage.props.modal?.component) {
      loadModal(nextPage.props.modal, nextPage);
    }
  });

  // Inertia fires no event when a visit replaces a history entry, while the modal
  // does not change when a reload of its backdrop adds one.
  router.on('navigate', track);
  onModalChange(track);

  router.on('navigate', forgetNewModals);

  // Prefetched modals include the page they open over, so they are outdated once that page
  // changes, also by a response with validation errors, which Inertia counts as no success.
  router.on('prefetched', ({ detail }) => rememberPrefetched(detail));
  const flush = () => flushModals(router);

  router.on('beforeUpdate', flush);
  router.on('navigate', flush);
  router.on('clientVisit', flush);
};

/**
 * Set up modals with the first page. Call this once, in the `setup` or `withApp` callback of
 * `createInertiaApp()`. Modals load like the pages of the app, unless they get a `resolve`
 * callback of their own.
 */
const setupModal = ({ resolve, page } = {}) => {
  if (!page) {
    throw new Error('Inertia Modal requires the first page: pass page: props.initialPage.')
  }

  setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page));

  // A server sets up the app for every page it renders, but never visits one.
  if (typeof window === 'undefined') {
    return
  }

  // Inertia loads the deferred props of the first page before it reports the page, and
  // `<Modal>` may render later, such as when a lazy component makes React wait.
  showsPage(page);
  followVisits({ router, http, page: currentPage, onModalChange });
  followPages(router);
};

export { Modal, modalData, setupModal, useModal };
