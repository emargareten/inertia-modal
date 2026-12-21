import { computed, ref, watch, defineAsyncComponent, h, nextTick, defineComponent, toRaw } from 'vue';
import { usePage, router, http } from '@inertiajs/vue3';

const path = (name) => `modal.props.${name}`;

/**
 * Get the path of a modal prop, or of several, as Inertia names them in partial visits and
 * in the `data` of its components, since the modal is a prop of the page behind it.
 *
 * @example router.reload({ only: [modalData('stats')] })
 * @example <Deferred :data="modalData(['stats', 'history'])">
 */
const modalData = (names) => Array.isArray(names) ? names.map(path) : path(names);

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

  for (const name of new Set([...current.searchParams.keys(), ...visit.url.searchParams.keys()])) {
    const values = visit.url.searchParams.getAll(name);
    const currentValues = current.searchParams.getAll(name);
    const isRemoved = values.length === 0;

    // A parameter that is removed can also be one of the modal itself, which the page does
    // not have or has with another value.
    if (isSame(values, currentValues) || (isRemoved && !isSame(url.searchParams.getAll(name), currentValues))) {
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
    headers['X-Inertia-Modal-Backdrop'] = urlOfBackdrop(visit, page, currentURL);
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

let resolver;

const setResolver = (callback) => {
  resolver = callback;
};

const resolveComponent = async (name) => {
  if (!resolver) {
    throw new Error('Inertia Modal requires a component resolver. Pass a resolve callback when installing the modal plugin.')
  }

  const module = await resolver(name);

  return module.default || module
};

const page = usePage();
const modal$1 = computed(() => page.props?.modal);
const props = computed(() => modal$1.value?.props);

const show = ref(false);
const vnode = ref();

let componentName;
let component;

const controller = createModalController({
  router,
  modal: () => modal$1.value,
  render: (current) => {
    if (!current) {
      vnode.value = false;

      return
    }

    const name = current.component;

    if (name !== componentName) {
      componentName = name;
      component = defineAsyncComponent(() => resolveComponent(name));
    }

    vnode.value = h(component, { ...current.props, key: current.key });
  },
  show: (visible) => {
    show.value = visible;
  },
  afterRender: nextTick,
});

// A server renders pages of many users, who must not see each other's modals. These are
// only shown in the browser.
if (typeof window !== 'undefined') {
  // Two levels deep covers the modal and its props, which are passed to the component.
  // The component itself reacts to changes within a prop.
  watch(modal$1, () => controller.update(), { deep: 2, immediate: true });
}

const useModal = () => ({ show, vnode, close: controller.close, redirect: controller.redirect, props });

const Modal = defineComponent({
  setup() {
    const { vnode } = useModal();

    return () => vnode.value
  },
});

/**
 * Closing a modal loads the page beneath it from scratch. Have `<InfiniteScroll>` start
 * over as well, or it would continue after the pages it had loaded before. The same goes
 * for what it remembers for when the user comes back to the history entry.
 */
const restartInfiniteScroll = (currentPage, nextPage) => {
  for (const [name, scrollProp] of Object.entries(nextPage.scrollProps ?? {})) {
    // A partial response leaves out what it did not load again.
    if (scrollProp === currentPage.scrollProps?.[name]) {
      continue
    }

    nextPage.scrollProps[name] = { ...scrollProp, reset: true };
    nextPage.rememberedState = Object.fromEntries(
      Object.entries(nextPage.rememberedState ?? {}).filter(([key]) =>
        key !== `inertia:infinite-scroll-data:${name}` && key !== `inertia:infinite-scroll-elements:${name}`),
    );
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
 * Keep the scroll position and state of the page behind a modal when a visit opens
 * or closes the modal. Other options than Inertia's default are left alone.
 *
 * `currentPage()` gives the page on the screen.
 */
const preserveByDefault = (visit, currentPage) => {
  if (visit.preserveScroll === false) {
    visit.preserveScroll = (page) => keepsCurrentPage(page, currentPage());
  }

  if (visit.preserveState === false) {
    visit.preserveState = (page) => {
      const preserve = keepsCurrentPage(page, currentPage());

      // Inertia already carried the remembered state over, since it only checks
      // whether this option is set at that point.
      if (!preserve) {
        delete page.rememberedState;
      }

      return preserve
    };
  }
};

const parse = (data) => typeof data === 'string' ? JSON.parse(data) : data;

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
  const track = () => trackEntry(Boolean(currentPage()?.props.modal?.component));

  router.on('before', ({ detail: { visit } }) => {
    visit.headers = modalHeaders(visit, currentPage(), window.location.href);

    preserveByDefault(visit, currentPage);
  });

  http.onResponse((response) => {
    const page = currentPage();

    if ('x-inertia-modal' in response.headers) {
      response.data = applyBackdrop(page, parse(response.data), response.headers['x-inertia-modal-backdrop']);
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

    if (page.props.modal && !nextPage.props.modal) {
      restartInfiniteScroll(page, nextPage);
    }

    // Like on any page, later reloads only keep the data of a visit when it became a part
    // of the current URL. `<InfiniteScroll>` leaves the URL alone, for example.
    if (nextPage.props.modal?.backdropURL && nextPage.url === page.url) {
      nextPage.props.modal.backdropURL = backdropURL(page);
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

const modal = {
  install(app, { resolve } = {}) {
    if (typeof resolve !== 'function') {
      throw new Error('Inertia Modal requires a resolve option when installing the plugin.')
    }

    setResolver(resolve);

    // A server installs the plugin for every page it renders, but never visits one.
    if (typeof window === 'undefined') {
      return
    }

    const page = usePage();

    followVisits({
      router,
      http,
      // `usePage()` only has a part of the page data.
      page: () => toRaw(app.config.globalProperties.$page),
      onModalChange: (callback) => watch(() => page.props?.modal, callback),
    });
  },
};

export { Modal, modal, modalData, useModal };
