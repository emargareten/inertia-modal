import { usePage, router, progress, App, http } from '@inertiajs/react';
import { useSyncExternalStore, useLayoutEffect, createElement, Suspense, useState, useEffect, Component, StrictMode, cloneElement, Fragment } from 'react';

const path = (name) => name === undefined ? '_modal.props' : `_modal.props.${name}`;

/**
 * Get the path of a modal prop, of several, or of all without a name, as Inertia names them in partial visits and
 * in the `data` of its components, since the modal is a prop of the page behind it.
 *
 * @example router.reload({ only: [modalData('stats')] })
 * @example form.post('/users', { only: [modalData()] })
 * @example <Deferred :data="modalData(['stats', 'history'])">
 */
const modalData = (names) => Array.isArray(names) ? names.map(path) : path(names);

// Tells that a visit closes the modal. The server answers with it to have the browser close the modal.
const CLOSE_HEADER = 'X-Inertia-Modal-Close';

// Holds back the answer to a visit until a modal has animated out. It does not leave the browser.
const HOLD_HEADER = 'X-Inertia-Modal-Hold';

// Has a modal close to the page behind it as it is. It does not leave the browser.
const KEEP_HEADER = 'X-Inertia-Modal-Keep';

// Tells where to load props of the page behind the modal from. It does not leave the browser.
const BACKDROP_HEADER = 'X-Inertia-Modal-Backdrop';

// Has a modal answer as if its URL was opened directly, with its own base URL. The server sends it
// back when the browser has to load such a modal in full.
const DIRECT_HEADER = 'X-Inertia-Modal-Direct';

// What `<InfiniteScroll>` sends when it loads another page of a list.
const MERGE_INTENT_HEADER = 'X-Inertia-Infinite-Scroll-Merge-Intent';

// Has the modal on the screen open again when the next one closes, in any case that the app
// writes it in.
const RETURN_HEADER = 'x-inertia-modal-return';

// Tells the server where the modal on the screen closes to, for when it has nothing left to show.
const REDIRECT_HEADER = 'X-Inertia-Modal-Redirect';

// Tells visits apart. The browser sends it again when it follows a redirect.
const VISIT_HEADER = 'X-Inertia-Modal-Visit';

// Tells that a visit loads the modal on the screen again.
const RELOAD_HEADER = 'X-Inertia-Modal-Reload';

const comparable = (url) => {
  const { origin, pathname, searchParams } = new URL(url, window.location.href);

  searchParams.sort();

  return `${origin}${pathname}?${searchParams}`
};

/**
 * Compare two URLs regardless of their hash and the order of their parameters.
 */
const isSameURL = (url, otherURL) => comparable(url) === comparable(otherURL);

/**
 * The path of a URL as Laravel routes it. A link may encode other characters than `route()` does,
 * such as the `@` of an email address, or end with a slash.
 */
const routePath = (url) => new URL(url, window.location.href).pathname
  .replace(/(%[\da-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded)
    } catch {
      return encoded
    }
  })
  .replace(/\/+$/, '');

/**
 * Whether two URLs of the app have the same path.
 */
const isSamePath = (url, otherURL) => routePath(url) === routePath(otherURL);

/**
 * Give a URL that the server answered with the fragment of the URL that was requested, which the
 * server does not see. A redirect to another page leaves it behind.
 */
const keepFragment = (url, requestedURL) => {
  const { hash } = new URL(requestedURL, window.location.href);

  return isSamePath(url, requestedURL) && !url.includes('#') ? `${url}${hash}` : url
};

/**
 * The URL as the browser can request it. The server may see another origin than the browser,
 * such as behind a proxy.
 */
const onThisOrigin = (url) => {
  const { pathname, search } = new URL(url, window.location.href);

  return `${window.location.origin}${pathname}${search}`
};

/**
 * The URL as Inertia has it in `usePage().url`: without the origin.
 */
const withoutOrigin = (url, base = window.location.href) => {
  const { pathname, search, hash } = new URL(url, base);

  return `${pathname}${search}${hash}`
};

/**
 * Whether two URLs have the same values for a parameter.
 */
const hasSameValues = (url, otherURL, name) => {
  return JSON.stringify(url.searchParams.getAll(name)) === JSON.stringify(otherURL.searchParams.getAll(name))
};

/**
 * Give a URL the values that another URL has for a parameter.
 */
const copyValues = (url, otherURL, name) => {
  url.searchParams.delete(name);
  otherURL.searchParams.getAll(name).forEach((value) => url.searchParams.append(name, value));
};

/**
 * Where the modal and the modals beneath it close to, nearest first. The last one is the page
 * beneath every modal. A modal that was opened directly, or always closes to its base URL, only
 * has that one.
 */
const closeURLs = ({ baseUrl, closeURLs: urls }) => urls?.length > 0 ? urls : [baseUrl];

/**
 * The URL that the modal closes to. A modal that closes to the page it opened over closes
 * to that page as it is now, which may have been loaded with other data while the modal
 * was open, such as a filter. Other close URLs, such as a previous modal or the base URL of
 * `forceBase()`, stay as they are.
 */
const closeURL = (modal) => {
  const [url] = closeURLs(modal);
  const { backdropURL, openedOver, forceBase } = modal;

  return backdropURL && openedOver && !forceBase && isSameURL(url, openedOver)
    ? new URL(backdropURL, window.location.href).href
    : url
};

const wantsReturn = (headers) => Object.entries(headers)
  .some(([name, value]) => name.toLowerCase() === RETURN_HEADER && value && value !== 'false');

/**
 * The parameters of a URL as PHP reads them: all values of a list or an object belong to one
 * parameter. Laravel writes the index of every value in a list, while Inertia leaves it out.
 */
const readParams = (url) => {
  const params = Object.create(null);

  for (const [name, value] of new URL(onThisOrigin(url)).searchParams) {
    const values = params[name.split('[')[0]] ??= [];
    const [list] = name.split('[]');
    const index = values.filter(([other]) => other.startsWith(`${list}[`)).length;

    values.push([name.replace('[]', `[${index}]`), value]);
  }

  return params
};

/**
 * Whether two URLs show the same modal. The server may see another origin than the browser.
 *
 * A modal may be reached again with other parameters, such as the active tab. These only matter
 * when both URLs have a different value for the same one, unless they have to match exactly.
 */
const isSameModal = (url, otherURL, exactly) => {
  const [params, otherParams] = [url, otherURL].map(readParams);

  return isSamePath(url, otherURL)
    && Object.keys({ ...params, ...otherParams }).every((name) => name in params && name in otherParams
      ? JSON.stringify(params[name]) === JSON.stringify(otherParams[name])
      : !exactly)
};

/**
 * Put the modal on the screen on top of the close URLs. When it is already among them, it moves
 * to the top, so that modals linking to each other do not pile up. The last URL always stays.
 */
const stackModal = (url, urls) => isSameModal(url, urls.at(-1), true)
  ? urls
  : [url, ...urls.filter((other) => !isSameModal(url, other, true))];

/**
 * Where a modal closes to that a visit with the headers opened over the page on the screen. There
 * are no URLs when the last one, of the page beneath every modal, leads to this modal instead:
 * only its base URL is left then.
 *
 * A modal may be reached without closing the modals above it, such as through a link or a redirect
 * after a form. Its own URL is then among the close URLs, and only the ones beneath it are left.
 */
const nextCloseURLs = (page, url, headers) => {
  const { _modal: modal } = page.props;
  const shownURL = onThisOrigin(page.url);
  const isShown = isSameModal(url, shownURL, true);

  if (!modal) {
    return isShown ? [] : [shownURL]
  }

  const urls = closeURLs(modal);
  const closes = Boolean(headers[CLOSE_HEADER]);

  // The visit tells where this modal closes to, even when it is also further down.
  if (closes || wantsReturn(headers)) {
    const next = closes ? urls.slice(1) : stackModal(shownURL, urls);

    return next.length > 0 && isSameModal(url, next[0], true) ? next.slice(1) : next
  }

  // The modal on the screen loads again, such as for its deferred props.
  if (isShown) {
    return urls
  }

  // Between modals that share a path, the parameters are all that sets them apart. A page may
  // share the path of its modals as well.
  const isExact = isSamePath(url, shownURL);
  const own = urls.findIndex((other, index) => isSameModal(url, other, isExact || index === urls.length - 1));

  return urls.slice(own + 1)
};

const isEmpty = (value) => (value ?? '') === '' || (typeof value === 'object' && Object.keys(value).length === 0);
const isObject = (value) => typeof value === 'object' && !Array.isArray(value);

// What tells apart whom or what a value is about, such as the user in `auth.user`.
const IDENTIFIERS = ['id', 'email'];

/**
 * Whether two objects are about something else, such as another user. Further down, only an
 * identifier tells: other values may differ by page, such as the name of the route, next to data
 * that was flashed.
 */
const isOther = (value, other, isNested = false) => Object.keys(value).some((name) => {
  const [item, otherItem] = [value[name], other[name]];

  if (isEmpty(item) || isEmpty(otherItem) || Array.isArray(item)) {
    return false
  }

  return isObject(item) && isObject(otherItem)
    ? isOther(item, otherItem, true)
    : item !== otherItem && (!isNested || IDENTIFIERS.includes(name))
});

/**
 * Fill what a shared prop of the page is missing with what the modal has, which may be data that
 * was flashed to the session for only one response. Anything that the page has itself stays, also
 * as a whole when it is about something else, such as another user.
 */
const fillFrom = (value, shared) => {
  if (isEmpty(value)) {
    return value === undefined || !isEmpty(shared) ? shared : value
  }

  if (isEmpty(shared) || !isObject(value) || !isObject(shared) || isOther(value, shared)) {
    return value
  }

  const names = new Set([...Object.keys(shared), ...Object.keys(value)]);

  return Object.fromEntries([...names].map((name) => [name, fillFrom(value[name], shared[name])]))
};

const isSame = (value, other) => value === other || (
  [value, other].every((item) => typeof item === 'object' && item !== null)
  && Array.isArray(value) === Array.isArray(other)
  && Object.keys(value).length === Object.keys(other).length
  && Object.keys(value).every((name) => name in other && isSame(value[name], other[name]))
);

/**
 * Give the shared prop of a page what changed while that page was on its way, such as by a form
 * in the modal, since that is newer.
 */
const addChanges = (value, shared, before) => {
  if (isSame(shared, before)) {
    return value
  }

  if (![value, shared, before].every((item) => !isEmpty(item) && isObject(item))) {
    return shared
  }

  const names = new Set([...Object.keys(shared), ...Object.keys(value)]);

  return Object.fromEntries([...names]
    .map((name) => [name, addChanges(value[name], shared[name], before[name])])
    .filter(([, changed]) => changed !== undefined))
};

/**
 * The shared prop of a page that arrives behind a modal. The screen already has that prop from
 * the modal: `shared` now, and `before` when the page was requested.
 */
const mergeShared = (value, shared, before) => addChanges(fillFrom(value, before), shared, before);

// What Inertia remembers about the props of a page.
const PAGE_METADATA = ['scrollProps', 'deferredProps', 'sharedProps', 'onceProps', 'rescuedProps', 'liveProps'];

// What tells Inertia to merge the props of a partial response into those on the screen.
const MERGE_METADATA = ['mergeProps', 'prependProps', 'deepMergeProps', 'matchPropsOn'];

/**
 * Whether the path of a prop is the modal or something in it.
 */
const isModalPath = (path) => typeof path === 'string' && (path === '_modal' || path.startsWith('_modal.'));

/**
 * Metadata is a list of prop paths, or an object with such lists or with details
 * about a prop. The path of the prop is then the key or the `prop` of the details.
 */
const filterMetadata = (metadata, belongs) => {
  if (!metadata) {
    return metadata
  }

  if (Array.isArray(metadata)) {
    return metadata.filter(belongs)
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .map(([key, value]) => [key, Array.isArray(value) ? value.filter(belongs) : value])
      .filter(([key, value]) => Array.isArray(value) ? value.length > 0 : belongs(value.prop ?? key)),
  )
};

const withoutModalPaths = (metadata) => filterMetadata(metadata, (path) => !isModalPath(path));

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

// Modals that replace another one, by their key, until their response is on the screen. Inertia
// reads prefetched responses as soon as they arrive, so there may be several.
const newModals = new Map();

/**
 * Get the new modal that the page should have. Inertia merges the modal of a response into
 * the one on the screen when the visit asks for a part of the modal, such as with
 * `except: ['_modal.props.history']`, which would mix up the props of both.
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
 * visit asks for a part of the modal, such as with `except: ['_modal.props.history']`.
 */
const leaveOutModal = (url) => Object.assign([], { [LEFT_OUT]: url });

/**
 * The URL of the page that left out the modal, when the value stands in for a modal.
 */
const leftOutBy = (modal) => modal?.[LEFT_OUT];

/**
 * Whether the server just answered with a modal that opens directly, after a redirect that asked for
 * that, such as from a login page. Nothing of the page on the screen stays.
 */
const isRedirectedDirectly = (modal) => Boolean(modal?.direct && !modal.key);

/**
 * The URL of the page on the screen, not counting the modal over it. A modal that was opened
 * directly shows over the last of its close URLs.
 */
const backdropURL = ({ url, props: { _modal: modal } }) => modal
  ? modal.backdropURL ?? closeURLs(modal).at(-1)
  : url;

/**
 * The same URL for the app to use. A server has no location, and the base URL of a modal may be
 * relative to its own URL.
 */
const pageURL = (page) => withoutOrigin(backdropURL(page), new URL(page.url, 'http://localhost'));

/**
 * The same as a server knows it, for what takes over the HTML of one. The browser may remember
 * another URL than the base URL of the modal, from before a refresh.
 */
const serverPageURL = ({ url, props: { _modal: modal } }) => pageURL({
  url,
  props: { _modal: modal && { baseUrl: modal.baseUrl } },
});

/**
 * The modal of the page, after the page behind it was loaded from another URL, such as with a
 * filter.
 */
const moveBackdrop = (page, url) => ({
  // Where the first of the modals opened, to tell whether the page behind it changed.
  openedOver: backdropURL(page),
  ...page.props._modal,
  backdropURL: keepFragment(url, backdropURL(page)),
});

/**
 * What to load the page behind the modal from again, now that the response of a modal arrived:
 *
 * - `key`: tells this refresh apart from one that another modal asked for before.
 * - `url`: the base URL of a modal with `refreshPage(base: true)`, when that is another page than
 *   the one on the screen.
 * - `shared`: the names of the props that came with the modal, which may have data that was
 *   flashed to the session for only that response.
 */
const refreshFor = (page, { _modal: modal, ...shared }) => {
  const refresh = modal?.refreshPage
    ? { key: modal.key, url: modal.forceBase && !isSameURL(modal.baseUrl, backdropURL(page)) ? modal.baseUrl : undefined }
    : page.props._modal?.refresh;

  return refresh && { ...refresh, shared: [...new Set([...refresh.shared ?? [], ...Object.keys(shared)])] }
};

/**
 * Turn the response of a modal into the page on the screen with the modal over it. The headers
 * are the ones of the visit. Changes and returns the response.
 */
const applyBackdrop = (currentPage, response, headers = {}) => {
  const { _modal: modal } = response.props;
  const currentModal = currentPage.props._modal;
  const opensOtherModal = Boolean(currentModal && modal?.key && modal.key !== currentModal.key);
  const refresh = refreshFor(currentPage, response.props);

  // The props of another modal replace those of the current one.
  if (opensOtherModal) {
    for (const key of MERGE_METADATA) {
      response[key] = withoutModalPaths(response[key]);
    }
  }

  // The history entry also has the props of the page in it.
  response.encryptHistory ||= currentPage.encryptHistory;

  if (modal || currentModal) {
    const { refreshPage, ...shown } = modal ?? currentModal;
    const urls = nextCloseURLs(currentPage, response.url, headers);

    // The page that is still on its way turned out to be this modal, which has its own page.
    const isAwaited = urls.length === 0;
    const ownPage = isAwaited && currentModal?.direct ? shown.baseUrl : undefined;

    response.props._modal = {
      ...shown,
      closeURLs: shown.forceBase ? [shown.baseUrl] : urls,
      ...(refresh && { refresh: isAwaited && refresh.url ? { ...refresh, url: shown.baseUrl } : refresh }),
      backdropURL: ownPage ?? backdropURL(currentPage),
      openedOver: ownPage ?? currentModal?.openedOver ?? backdropURL(currentPage),
    };
  }

  // The page behind the modal still has to arrive, and shows the flash data once it is there.
  if (currentModal?.direct || refresh?.url) {
    Object.assign(response.props._modal, {
      ...(currentModal?.direct && { direct: true }),
      flash: { ...currentModal?.flash, ...response.flash },
    });
    response.flash = {};
  }

  if (opensOtherModal) {
    newModals.set(modal.key, response.props._modal);
  }

  // Inertia merges a partial response into the page on the screen by itself, except for the
  // names of the shared props, which may differ by route.
  if (!modal?.key) {
    response.sharedProps = mergeMetadata(currentPage.sharedProps, response.sharedProps);

    return response
  }

  const currentMetadata = (key) => {
    const metadata = key === 'deferredProps' ? missingDeferredProps(currentPage) : currentPage[key];

    // The page may still list props of a modal that was closed by a partial visit.
    return opensOtherModal || !currentModal ? withoutModalPaths(metadata) : metadata
  };

  response.component = currentPage.component;
  response.props = { ...currentPage.props, ...response.props };

  for (const key of PAGE_METADATA) {
    response[key] = mergeMetadata(currentMetadata(key), response[key]);
  }

  // Inertia uses these to load the deferred props again when the user comes back to
  // a history entry. It takes them from the page on the screen when the response is
  // partial, such as with `only: ['_modal']`, so add those of the modal there as well.
  if (currentPage.initialDeferredProps) {
    response.initialDeferredProps = mergeMetadata(currentMetadata('initialDeferredProps'), response.deferredProps);
    currentPage.initialDeferredProps = response.initialDeferredProps;
  }

  return response
};

/**
 * The page behind the modal as it is on the screen, as if the server answered with it. What did
 * not load yet, such as deferred props, loads then.
 */
const pageBehind = (page) => {
  const { component, version, encryptHistory, props } = page;
  const { _modal, ...pageProps } = props;
  const metadata = [...PAGE_METADATA, 'initialDeferredProps'].map((key) => [key, withoutModalPaths(page[key])]);

  return {
    component,
    version,
    encryptHistory,
    ...Object.fromEntries(metadata),
    deferredProps: withoutModalPaths(missingDeferredProps(page)),
    // The errors are the ones of a form in the modal.
    props: { ...pageProps, errors: {} },
    url: backdropURL(page),
  }
};

/**
 * The page as it is, for a request whose answer has no page.
 */
const unchanged = (page) => ({
  ...page,
  ...Object.fromEntries([...MERGE_METADATA, 'deferredProps'].map((key) => [key, undefined])),
  flash: {},
  props: { ...page.props, errors: {} },
});

/**
 * The page on the screen without the page behind its modal, which loads again, as if the modal
 * was opened directly. What came with the modal stays, such as shared props with flashed data.
 */
const withoutBackdrop = (page) => {
  const { _modal: modal } = page.props;
  const { url, shared } = modal.refresh;
  const belongs = (path) => isModalPath(path) || shared.includes(path.split('.')[0]);
  const metadata = [...PAGE_METADATA, 'initialDeferredProps'].map((key) => [key, filterMetadata(page[key], belongs)]);

  return {
    ...page,
    ...Object.fromEntries(metadata),
    props: {
      ...Object.fromEntries(Object.entries(page.props).filter(([name]) => shared.includes(name))),
      // Flash data on the screen stays there when the same page loads again.
      _modal: url ? modal : { ...modal, flash: page.flash },
    },
  }
};

/**
 * Add the page behind the modal to a page that only has the modal, which was opened directly.
 * Changes and returns the response with the page, which was loaded from the URL. The props are
 * the ones that were on the screen when it was requested.
 */
const addPage$1 = (page, response, loadedFrom, propsBefore) => {
  const { direct, refresh, refreshPage, flash, ...modal } = page.props._modal;

  // Anything but the shared props is something that the app changed while there was no page yet,
  // such as with `router.replaceProp()`.
  const names = page.sharedProps?.map((name) => name.split('.')[0]) ?? Object.keys(page.props);
  const shared = names
    .filter((name) => page.props[name] !== undefined)
    .map((name) => [name, mergeShared(response.props[name], page.props[name], propsBefore[name])]);

  response.props = {
    ...response.props,
    ...Object.fromEntries(shared),
    _modal: {
      openedOver: backdropURL(page),
      ...modal,
      ...(refresh?.url && { openedOver: refresh.url }),
      backdropURL: keepFragment(response.url, loadedFrom),
      openedAs: page.component,
    },
  };
  response.flash = { ...flash, ...response.flash };

  // The modal is already loading its own deferred props.
  const { deferredProps, onceProps } = response;

  for (const key of PAGE_METADATA) {
    response[key] = mergeMetadata(response[key], page[key]);
  }

  response.deferredProps = missingDeferredProps({ ...response, deferredProps, initialDeferredProps: undefined });
  response.initialDeferredProps = mergeMetadata(deferredProps, page.initialDeferredProps ?? page.deferredProps);

  // The server leaves out a prop that the modal already has under the same key. Inertia then
  // copies its value to where the page has it.
  response.onceProps = mergeMetadata(page.onceProps, onceProps);

  // The history entry still has the data of the modal in it.
  response.encryptHistory ||= page.encryptHistory;

  // The page has the URL of the modal.
  response.url = page.url;

  return response
};

/**
 * Read what was kept in the session storage, which outlives a full page load in the same tab.
 */
const readStored = (key) => {
  try {
    return JSON.parse(window.sessionStorage.getItem(key)) ?? undefined
  } catch {
    return undefined
  }
};

/**
 * Keep a value in the session storage. Returns whether that worked, since the browser may not
 * allow it.
 */
const store = (key, value) => {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value ?? null));

    return true
  } catch {
    return false
  }
};

const STORAGE_KEY$2 = 'inertia-modal-entries';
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

// The keys of the history entries that show a modal. Kept in the session storage, since history
// entries outlive a page refresh. Without it, only the entry right before the modal can be
// recognized.
const readModalEntries = () => readStored(STORAGE_KEY$2) ?? [];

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

  store(STORAGE_KEY$2, hasModal ? [...others, key] : others);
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

let closing;

/**
 * A promise for when the browser is back at the entry that a modal closes to, while the page
 * already shows.
 */
const whileClosing = () => closing;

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
  let isLeaving = false;
  let returned;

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
    isLeaving = true;

    try {
      await leaveModal();

      return callback?.(result)
    } finally {
      returned?.();
    }
  };

  return {
    ...options,
    replace: true,
    onBeforeUpdate: (response) => {
      page = response;
      closing = new Promise((resolve) => {
        returned = () => {
          closing = undefined;
          resolve();
        };
      });

      return options.onBeforeUpdate?.(response)
    },
    onSuccess: afterLeaving(options.onSuccess),
    onError: afterLeaving(options.onError),
    onFinish: (visit) => {
      // The page did not show, unless another visit interrupted this one: it still leaves then.
      setTimeout(() => isLeaving || returned?.());

      return options.onFinish?.(visit)
    },
  }
};

/**
 * Whether the page behind the modal stays on the screen, because a modal opens
 * over it or because the modal closes and leads back to it.
 */
const keepsCurrentPage = (page, current) => {
  const { _modal: modal } = page.props;

  if (modal && leftOutBy(modal) === undefined) {
    return !isRedirectedDirectly(modal)
  }

  return Boolean(current?.props._modal)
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
  // Older versions of Inertia keep options that are undefined.
  const { preserveScroll = false, preserveState = false } = visit;

  if (preserveScroll === false) {
    visit.preserveScroll = (page) => keepsCurrentPage(page, currentPage());
  }

  if (preserveState === false) {
    visit.preserveState = preserveStateWhen((page) => keepsCurrentPage(page, currentPage()));
  } else if (currentPage()?.props._modal && (preserveState === 'errors' || typeof preserveState === 'function')) {
    visit.preserveState = preserveStateWhen(preserveState === 'errors' ? hasErrors : preserveState);
  }
};

/**
 * Call back with the page that Inertia makes of the response to a visit. Its events do not
 * tell which visit a page is from, while it asks a visit whether that page keeps its state.
 */
const whenAnswered = (visit, callback) => {
  const { preserveState } = visit;

  visit.preserveState = (page) => {
    callback(page);

    if (typeof preserveState === 'function') {
      return preserveState(page)
    }

    return preserveState === 'errors' ? hasErrors(page) : preserveState
  };
};

// The history of the browser keeps the keys, which may come from an earlier page load.
const newKey = () => `${Date.now()}-${Math.random()}`;

/**
 * Whether the visit loads the modal again, like `router.reload()` and polling do, or a search in
 * the modal with `preserveState: true`. As with any page, the modal then keeps its state, such as
 * the input of a form.
 */
const reloadsModal = (visit, page) => Boolean(page?.props._modal)
  && visit.method === 'get'
  && visit.preserveState === true
  && visit.url.pathname === window.location.pathname;

/**
 * Give the modal of a response its key, which tells modals apart. A new modal gets a new one, so
 * it does not take over the state of the previous one. The modal on the screen keeps its key when
 * it loads again, and when the response has validation errors: its form must stay mounted to
 * receive Inertia's `onError` callback. Only a part of it gets no key.
 *
 * The headers are the ones of the request, and the page is the one that was on the screen then.
 */
const giveKey = ({ url, props }, headers, page) => {
  const { _modal: modal } = props;

  if (!modal) {
    return
  }

  const current = page?.props._modal;
  const isSame = modal.component === current?.component;
  const { 'X-Inertia-Partial-Data': only, 'X-Inertia-Partial-Except': except } = headers;

  // Inertia adds this to the modal on the screen.
  if (isSame && only && !only.split(',').includes('_modal')) {
    return
  }

  const isCurrent = isSame && (
    headers[RELOAD_HEADER]
    || hasErrors({ props })
    // Asks for all but a part of the modal, and did not lead to another one.
    || (!only && except && isSamePath(url, page.url))
  );

  modal.key = isCurrent ? current.key : newKey();

  // Only a modal that opens as a whole has the page behind it load again.
  if (isCurrent || only || except) {
    delete modal.refreshPage;
  }
};

const STORAGE_KEY$1 = 'inertia-modal-open';
const NEXT_STORAGE_KEY = 'inertia-modal-next';

const isAtURL = (remembered) => Boolean(remembered) && isSameURL(remembered.url, window.location.href);

/**
 * What is behind the modal on the screen, or about to show there with `refreshPage(base: true)`.
 */
const behind = (page) => {
  const { refresh, openedOver } = page.props._modal ?? {};
  const url = refresh?.url ?? backdropURL(page);

  return { backdropURL: url, openedOver: refresh?.url ?? openedOver ?? url }
};

/**
 * Remember where the modal on the screen closes to and what is behind it, for when the browser
 * loads its URL again, such as with a refresh. The server then only knows its base URL.
 */
const rememberModal = (page) => {
  const modal = page?.props._modal;

  if (!modal?.component) {
    return forgetModal$1()
  }

  // The modal did open without a full page load, or again.
  if (isAtURL(readStored(NEXT_STORAGE_KEY))) {
    store(NEXT_STORAGE_KEY, undefined);
  }

  store(STORAGE_KEY$1, {
    url: window.location.href,
    closeURLs: closeURLs(modal),
    ...behind(page),
  });
};

const forgetModal$1 = () => store(STORAGE_KEY$1, undefined);

/**
 * Remember the same for a modal that is about to open with a full page load, since the assets of
 * the app changed. The headers are the ones of the visit to it. The modal on the screen is still
 * remembered as well, since the browser stays there when the URL is a download.
 */
const rememberNextModal = (page, location, headers) => {
  // Such as to log in at another site.
  if (new URL(location, window.location.href).host !== window.location.host) {
    return
  }

  const url = onThisOrigin(location);
  const urls = nextCloseURLs(page, url, headers);

  if (urls.length > 0) {
    store(NEXT_STORAGE_KEY, {
      url,
      closeURLs: urls,
      ...behind(page),
      // Otherwise the modal on the screen loads again.
      isOther: !page.props._modal || !isSameURL(url, page.url),
    });
  }
};

const takeRemembered = () => {
  const remembered = [NEXT_STORAGE_KEY, STORAGE_KEY$1].map(readStored).find(isAtURL);

  store(NEXT_STORAGE_KEY, undefined);

  return remembered
};

/**
 * Give the modal of the first page a key, and the URLs that it had before the browser loaded it in
 * full. Changes the page, so call this before the app mounts: a modal may close as soon as it does.
 */
const restoreModal = (page) => {
  const remembered = takeRemembered();

  if (!page.props._modal?.direct || page.props._modal.key) {
    return
  }

  const modal = page.props._modal = { ...page.props._modal, key: newKey() };

  if (!remembered) {
    return
  }

  const { closeURLs: urls, backdropURL, openedOver, isOther } = remembered;

  // This modal always shows its base page, while it did not open yet, or that page failed.
  if (modal.forceBase && modal.refreshPage && (isOther || !isSamePath(backdropURL, modal.baseUrl))) {
    return
  }

  page.props._modal = {
    ...modal,
    ...(!modal.forceBase && { closeURLs: urls }),
    backdropURL,
    openedOver,
  };
};

const reviveBigInteger = (key, value) => typeof value?.$bigint === 'string' ? BigInt(value.$bigint) : value;

/**
 * Parse the page in a response like Inertia does. The oldest versions that this package supports
 * do not export a parser. With `preserveBigIntegers`, large integers arrive as
 * `{ $bigint: '9007199254740993' }`.
 */
const parse = (data) => {
  if (typeof data !== 'string') {
    return data
  }

  const page = JSON.parse(data);

  return page?.preserveBigIntegers === true ? JSON.parse(data, reviveBigInteger) : page
};

/**
 * Give a response its data when Inertia reads that, which is when it is the turn of the
 * response. Another one may have changed the page on the screen by then.
 */
const readLazily = (response, read) => {
  const define = (descriptor) => Object.defineProperty(response, 'data', {
    ...descriptor, configurable: true, enumerable: true,
  });
  const set = (value) => define({ value, writable: true });

  return define({ get: () => set(read()).data, set })
};

const LOCATION_HEADER = 'x-inertia-location';

const PART_OF_PAGE = Symbol('part of page');

/**
 * The URL that a part of the page behind the modal was loaded from, when the page is made of
 * a response with such a part.
 */
const partLoadedFrom = (page) => page[PART_OF_PAGE]?.loadedFrom;

/**
 * Take what the request for a part of the page behind the modal said about itself, when the
 * page is made of its response.
 */
const takePartOfPage = (page) => {
  const part = page[PART_OF_PAGE];

  delete page[PART_OF_PAGE];

  return part
};

/**
 * When the assets of the app changed, the server asks to load the URL of the request in full. Have
 * the browser load the modal instead, since only the request went to the page behind it.
 */
const stayAtModal = (response, url) => {
  const { headers } = response;
  const location = headers[LOCATION_HEADER];

  if (location && isSamePath(location, url)) {
    headers[LOCATION_HEADER] = window.location.href;
  }

  return response
};

/**
 * Whether the server asks to load the URL of a request in full since the assets of the app changed.
 * An app may also lead to any URL that way, such as after logging in. Only older versions of
 * inertia-laravel don't tell the new version of the assets. Laravel may write the parameters of the
 * URL in another way than the browser.
 */
const hasNewAssets = ({ headers }, { method, url }, page) => {
  const version = headers['x-inertia-version'];

  return version
    ? version !== page?.version
    : method === 'get' && isSamePath(onThisOrigin(headers[LOCATION_HEADER]), url)
};

/**
 * Whether a request loads props that the page already has again, such as after a change.
 */
const loadsAgain = (headers, { props }) => {
  const names = headers['X-Inertia-Partial-Data']?.split(',');

  return !names || names.some((name) => valueAt(props, name) !== undefined)
};

/**
 * Have the requests for props of the page behind a modal go to the URL of that page. They hold
 * it in a header, with anything else to know about the request, which does not leave the browser.
 *
 * Only the request goes there. For Inertia, the visit and its response stay at the URL in the
 * address bar, the one of the modal. It then cancels the visit when the user leaves the modal,
 * and does not take the response for one that leaves the modal.
 *
 * `onResponse()` gets every response, before Inertia does, with the headers of its request and
 * the page that was on the screen then. `backdropLoader` loads the page behind a modal.
 */
const sendToPages = ({ http, page: currentPage, backdropLoader, onResponse }) => {
  const client = http.getClient();

  // How many requests load props of the page behind the modal again.
  let reloads = 0;

  const read = (data, part) => {
    const page = currentPage();
    const loadedFrom = leftOutBy(data?.props?._modal);

    // The server may redirect to another page, such as for logging in.
    if (loadedFrom === undefined || data.component !== page.component) {
      return data
    }

    // The page of the base URL took the place of the one that this is for, such as with another
    // filter. Inertia keeps the props that a response leaves out.
    if (page.props._modal && page.props._modal.openedOver !== part.openedOver) {
      return { component: data.component, props: {}, url: page.url, version: data.version }
    }

    // Inertia keeps the modal on the screen, like any prop that a response leaves out.
    delete data.props._modal;

    return Object.assign(data, { url: page.url, [PART_OF_PAGE]: { ...part, loadedFrom } })
  };

  const receive = (response, part) => {
    const { data } = response;

    // The page may still change until it is the turn of this response.
    return stayAtModal(readLazily(response, () => read(data, part)), part.url)
  };

  /**
   * Close a modal to the page behind it, which only comes from the server when it has to. That
   * also cancels the requests for props of the page, so those come along then.
   */
  const closeModal = async (config, keep) => {
    const isWholePage = !config.headers['X-Inertia-Partial-Component'];

    return isWholePage && await backdropLoader.canCloseTo(config.url, keep)
      ? readLazily({ status: 200, headers: { 'x-inertia': 'true' } }, () => pageBehind(currentPage()))
      : client.request(config)
  };

  const send = async (config) => {
    const page = currentPage();
    const { [HOLD_HEADER]: hold = (answer) => answer, [KEEP_HEADER]: keep, ...headers } = config.headers ?? {};

    // Other requests of the app may go to another site, which may refuse a header it doesn't know.
    if (headers['X-Inertia']) {
      headers[VISIT_HEADER] = newKey();
    }

    if (config.method !== 'get') {
      backdropLoader.outdate();
    }

    const request = { ...config, headers };
    const response = await hold(headers[CLOSE_HEADER] ? closeModal(request, keep && reloads === 0) : client.request(request));

    // Older versions of Inertia still take the answer to a visit that was cancelled after it arrived.
    if (config.signal?.aborted) {
      return new Promise(() => {})
    }

    return onResponse(response, headers, page)
  };

  const request = async (config) => {
    const { [BACKDROP_HEADER]: part, ...headers } = config.headers ?? {};

    if (!part) {
      return send(config).catch((error) => {
        const page = currentPage();
        const { [LOCATION_HEADER]: location, [DIRECT_HEADER.toLowerCase()]: isDirect } = error.response?.headers ?? {};

        // Inertia is about to load this URL in full. It ignores the answer to a prefetch.
        if (location && !isDirect && headers['X-Inertia'] && headers.Purpose !== 'prefetch' && hasNewAssets(error.response, config, page)) {
          rememberNextModal(page, location, headers);
        }

        throw error
      })
    }

    const load = (url) => send({ ...config, url: onThisOrigin(url), headers: { ...headers, ...part.headers } });

    // This is for all of the page, and also takes the answers that Inertia counts as an error.
    if (part.load) {
      return part.load((url) => load(url).catch((error) => error.response ?? Promise.reject(error)))
    }

    const reloaded = loadsAgain(headers, currentPage()) ? 1 : 0;

    reloads += reloaded;

    try {
      return receive(await load(part.url), part)
    } catch (error) {
      if (error.response) {
        receive(error.response, part);
      }

      throw error
    } finally {
      reloads -= reloaded;
    }
  };

  http.setClient(Object.assign(Object.create(client), { request }));
};

// Otherwise modals that lead to each other as the page behind them would keep loading.
const MAX_MODALS = 10;
const MAX_REDIRECTS = 10;

const STORAGE_KEY = 'inertia-modal-reloaded';

/**
 * Whether the page only has a modal, which was opened directly, such as by a refresh or a
 * shared link. Its component is the one of the modal then, which should not show as a page.
 */
const isDirect = (page) => Boolean(page?.props?._modal?.direct);

/**
 * Where the page behind the modal has to load from, when it isn't there yet, or has to load again
 * since the modal asked for that with `refreshPage()`.
 */
const neededPage = (page) => {
  const { refresh } = page?.props?._modal ?? {};

  return isDirect(page) || refresh ? { key: refresh?.key, url: refresh?.url ?? backdropURL(page) } : undefined
};

const needsPage = (page) => Boolean(neededPage(page));

/**
 * The URL of the page that is about to show behind the modal, when that is not the page on the
 * screen: there is none yet, or the base URL of the modal leads to another one.
 */
const awaitedURL = (page) => isDirect(page) || page?.props._modal?.refresh?.url ? neededPage(page).url : undefined;

const isSamePage = (needed, other) => needed?.key === other?.key && needed?.url === other?.url;

/**
 * Whether the browser started with HTML from server-side rendering.
 */
const isServerRendered = () => Boolean(document.querySelector('[data-server-rendered]'));

const isPage = ({ status, headers }) => status < 400 && 'x-inertia' in headers;

/**
 * Load a page from the URL. The browser follows a redirect by itself, but does not tell the
 * fragment of the URL that it leads to, so Laravel leaves a redirect to one to the client.
 */
const follow = async (url, send, redirects = 0) => {
  const response = await send(url);
  const location = response.headers['x-inertia-redirect'];
  const next = location && new URL(location, onThisOrigin(url));
  const canFollow = next && redirects < MAX_REDIRECTS && next.host === window.location.host;

  return canFollow ? follow(next.href, send, redirects + 1) : { response, loadedFrom: url }
};

/**
 * Have the browser go to a redirect that can't be followed, such as one to another site. Inertia
 * would otherwise repeat the visit with the same options, which leads to the page that redirects.
 */
const leaveToRedirect = (response, loadedFrom) => {
  const { 'x-inertia-redirect': location, ...headers } = response.headers;

  return location
    ? { ...response, headers: { ...headers, 'x-inertia-location': new URL(location, onThisOrigin(loadedFrom)).href } }
    : response
};

/**
 * Whether to load the modal again, since the server got new assets after it rendered that. Only
 * once, or a cache that still has the old modal would have the browser reload it forever.
 */
const needsNewAssets = ({ status, headers }, page) => {
  const version = headers['x-inertia-version'];

  if (status !== 409 || !version || version === page.version) {
    return false
  }

  const reloaded = `${version} ${page.url}`;

  // Without storage, there is no telling whether it was reloaded.
  return readStored(STORAGE_KEY) !== reloaded && store(STORAGE_KEY, reloaded)
};

/**
 * Add the modal that turned out to be behind the modal on the screen. Closing leads to it
 * first, and then to the page behind it.
 */
const addModal = ({ deferredProps, ...page }, { baseUrl, flash }) => {
  const { _modal: modal } = page.props;
  const { refresh } = modal;

  return {
    ...page,
    props: {
      ...page.props,
      _modal: {
        ...modal,
        closeURLs: [...closeURLs(modal), baseUrl],
        flash: { ...modal.flash, ...flash },
        // The page that a refresh replaces is still on the screen.
        ...(refresh ? { refresh: { ...refresh, url: baseUrl } } : { backdropURL: baseUrl, openedOver: baseUrl }),
      },
    },
  }
};

const isLoop = ({ url, props: { _modal: modal } }, { baseUrl }) => {
  const urls = [url, ...closeURLs(modal)];

  return urls.length > MAX_MODALS || urls.some((other) => isSameURL(other, baseUrl))
};

/**
 * The scroll positions that Inertia keeps in the history entry of the page.
 */
const scrollPositions = () => {
  const { documentScrollPosition, scrollRegions = [] } = window.history.state ?? {};

  return { documentScrollPosition, scrollRegions }
};

const scrollBackTo = ({ documentScrollPosition, scrollRegions }) => window.requestAnimationFrame(() => {
  if (documentScrollPosition) {
    window.scrollTo(documentScrollPosition.left, documentScrollPosition.top);
  }

  document.querySelectorAll('[scroll-region]').forEach((region, index) => {
    if (scrollRegions[index]) {
      region.scrollTo(scrollRegions[index].left, scrollRegions[index].top);
    }
  });
});

/**
 * Loads the page behind a modal whenever the modal on the screen needs that: when it was opened
 * directly, so that there is no page yet, and when it asks to load the page again. The modal stays
 * open as it is when the page arrives.
 */
const createBackdropLoader = ({ router, page: currentPage, onModalChange }) => {
  let loading;

  // The modal whose page did not load, and the URL of that page, which the browser goes to.
  let failed = {};

  // Inertia already restores these after a refresh or going back, while there is nothing to
  // scroll yet, and forgets the ones of the scroll regions with the next visit.
  let positions = scrollPositions();

  // When the user comes back from another site, Inertia replaces the first page by the one in
  // the history, which may have the page behind the modal, and then reports it.
  let isFirstPage = true;

  /**
   * Whether the browser is leaving the modal on the screen for a page that failed to load. The
   * modal may still change until then, such as by its deferred props.
   */
  const isLeaving = () => isDirect(currentPage()) && failed.modalKey === currentPage().props._modal.key
    && failed.url === neededPage(currentPage()).url;

  const isWaitingFor = (request) => isSamePage(neededPage(currentPage()), request);

  /**
   * An answer that leaves the page on the screen as it is. Inertia ignores one for the component
   * that was on the screen before, and otherwise nothing changes.
   */
  const samePage = (request) => ({ ...currentPage(), component: request.component, deferredProps: undefined });

  /**
   * Turn the answer into the page to show, based on the page that is on the screen by then.
   */
  const receive = (request, answer, loadedFrom) => {
    const page = currentPage();

    if (!isWaitingFor(request)) {
      return samePage(request)
    }

    if (!isDirect(answer)) {
      request.arrivedComponent = answer.component;
      request.keepsState = isDirect(page) || (answer.component === page.component && isSameURL(answer.url, backdropURL(page)));

      const modalOnly = isDirect(page) ? page : withoutBackdrop(page);

      // Inertia only keeps what the modal remembers, such as a form, for the same component.
      return { ...addPage$1(modalOnly, answer, loadedFrom, request.props), component: page.component }
    }

    if (isLoop(page, answer.props._modal)) {
      console.error(`The modal at ${page.url} has no page behind it, since the base URLs lead back to the same modals.`);

      return { ...page, deferredProps: undefined }
    }

    return addModal(page, answer.props._modal)
  };

  const finish = (request) => {
    loading = loading === request ? undefined : loading;
  };

  /**
   * A refresh that failed is not tried again with every change of the modal. The page on the
   * screen stays, so that one shows the flash data that was waiting for another page.
   */
  const forgetRefresh = () => {
    const { flash } = currentPage().props._modal;

    router.replaceProp('_modal', ({ refresh, flash, ...modal }) => modal, {
      // Older versions of Inertia would load these again.
      deferredProps: undefined,
      ...(Object.keys(flash ?? {}).length > 0 ? { flash } : { preserveFlash: true }),
    });
  };

  const load = ({ key, url }) => {
    const { component, props } = currentPage();
    const request = { key, url, component, props, isDirect: isDirect(currentPage()), keepsState: true };

    request.arrival = new Promise((resolve) => {
      request.arrive = resolve;
    });

    // Only the request goes to the page. For Inertia, this visit stays at the URL of the modal,
    // so it keeps the history entry, and is cancelled when the user leaves the modal.
    router.visit(window.location.href, {
      async: true,
      replace: true,
      preserveScroll: () => request.keepsState,
      preserveState: preserveStateWhen(() => request.keepsState),
      // Keeps the flash data of a page that stays, without firing its event again.
      deferredProps: !request.isDirect && !props._modal.refresh.url,
      headers: {
        [BACKDROP_HEADER]: {
          url,
          headers: { [DIRECT_HEADER]: 'true' },
          load: async (send) => {
            const { response, loadedFrom } = await follow(url, send);

            if (isPage(response)) {
              const { data } = response;

              return readLazily(response, () => receive(request, parse(data), loadedFrom))
            }

            // Such as an error, or a page without Inertia. When there already is a page, Inertia
            // reports this like for any reload that fails.
            if (isWaitingFor(request) && !isDirect(currentPage())) {
              request.failure = stayAtModal(leaveToRedirect(response, loadedFrom), url);

              return request.failure
            }

            // Otherwise load it in full, so that the user sees the same as without the modal. This
            // has no answer for Inertia, since the browser leaves the page.
            if (isWaitingFor(request)) {
              failed = { url, modalKey: currentPage().props._modal.key };

              if (needsNewAssets(response, currentPage())) {
                window.location.reload();
              } else {
                // Or the modal would lead here again the next time.
                forgetModal$1();
                window.location.replace(onThisOrigin(url));
              }
            }

            finish(request);
            request.arrive(false);

            return new Promise(() => {})
          },
        },
      },
      onCancelToken: ({ cancel }) => {
        request.cancel = cancel;
      },
      onStart: () => {
        loading = request;
      },
      // Inertia is about to report the error, for which it has the answer already, and then shows
      // the page in it, such as the error page of the app. That would replace the modal as well.
      onHttpException: () => {
        request.failure.data = samePage(request);
      },
      onBeforeUpdate: (nextPage) => {
        nextPage.component = request.arrivedComponent ?? nextPage.component;
        finish(request);
      },
      onFinish: ({ cancelled, interrupted }) => {
        request.arrive(request.arrivedComponent && !cancelled && !interrupted);

        if (!request.isDirect && !cancelled && !interrupted && isWaitingFor(request)) {
          return forgetRefresh()
        }

        finish(request);

        if (request.isDirect && request.arrivedComponent) {
          scrollBackTo(positions);
        }
      },
    });
  };

  const update = () => {
    if (isFirstPage || isLeaving()) {
      return
    }

    const needed = neededPage(currentPage());

    if (loading && !isSamePage(loading, needed)) {
      loading.cancel();
      finish(loading);
    }

    if (needed && !loading) {
      load(needed);
    }
  };

  // Let Inertia finish showing the page first.
  const updateSoon = () => queueMicrotask(update);

  router.on('navigate', () => {
    positions = isFirstPage ? positions : scrollPositions();
    isFirstPage = false;
    updateSoon();
  });
  router.on('clientVisit', updateSoon);
  onModalChange(updateSoon);

  return {
    isLeaving,

    /**
     * Whether the visit loads the page behind the modal.
     */
    isLoading: (visit) => Boolean(visit.headers[BACKDROP_HEADER]?.load),

    /**
     * Whether the modal can close to the page of the URL without loading that again. This waits
     * for the page when it is on its way, which may be another one after a redirect. When it is
     * there already, `keep` tells whether it may show as it is.
     */
    canCloseTo: async (url, keep) => {
      const isThere = loading
        ? isSameURL(url, loading.url) && await loading.arrival
        : keep && isSameURL(url, backdropURL(currentPage()));

      return isThere && !needsPage(currentPage())
    },

    /**
     * Tell that the page that is on its way may miss a change, such as by a form in the modal.
     */
    outdate: () => loading?.arrive(false),
  }
};

const depthOf = (modal) => modal ? closeURLs(modal).length : 0;

// What Inertia remembers itself, for the lists of the page.
const isOfInertia = (name) => name.startsWith('inertia:');

// What the last modal remembered. It may do that again while it animates out over the page.
let forgotten = [];

/**
 * Forget what a modal remembered once it is gone, such as the input of `useForm('EditUser', …)`,
 * or the next modal with that name would start with it. Inertia keeps that with the history entry,
 * and a modal gets what the page behind it has there.
 *
 * `remembered` has the names that were there before the modal opened: of the page, and of every
 * modal beneath it, so that one that the user returns to gets its own back. A modal that was there
 * before the page behind it, such as one that was opened directly, has its `own` names instead.
 */
const forgetModalState = (page, nextPage) => {
  const { _modal: modal } = page.props;
  const { _modal: nextModal } = nextPage.props;

  if (!modal && !nextModal) {
    // Another page may use the same names.
    forgotten = page.component === nextPage.component ? forgotten : [];

    return
  }

  if (nextModal === modal) {
    return
  }

  const state = nextPage.rememberedState ?? window.history.state?.page?.rememberedState ?? {};
  const names = Object.keys(state).filter((name) => modal || !forgotten.includes(name));

  if (modal && nextModal && modal.key === nextModal.key) {
    const isPageNew = awaitedURL(page) && !awaitedURL(nextPage);
    // The new page may use the same names as the one that was there before.
    const { remembered, own } = isPageNew
      ? { own: names.filter((name) => !modal.remembered?.[0].includes(name)) }
      : modal;

    nextPage.props._modal = { ...nextModal, remembered, own };

    return
  }

  const ofPage = names.filter((name) => !(modal?.own ?? names).includes(name));
  const beneath = Array.from({ length: depthOf(modal) }, (_, level) => modal.remembered?.[level] ?? ofPage);
  const levels = [...beneath, names];
  const [depth, nextDepth] = [beneath.length, depthOf(nextModal)];
  const kept = levels[nextDepth < depth ? nextDepth : nextDepth - 1];
  const isKept = (name) => isOfInertia(name) || kept.includes(name);

  forgotten = Object.keys(state).filter((name) => !isKept(name));

  // A page that starts from scratch has none.
  if (nextPage.rememberedState) {
    nextPage.rememberedState = Object.fromEntries(Object.entries(state).filter(([name]) => isKept(name)));
  }

  if (nextModal) {
    nextPage.props._modal = { ...nextModal, remembered: levels.slice(0, nextDepth) };
  }
};

let context;
let isCancelling = false;

// Whether the visit on its way has its answer, and is only running its callbacks.
let isAnswered = false;

/**
 * Give `openModal()` Inertia's `router`, and `page()`, the whole page on the screen.
 */
const setOpener = (options) => {
  context = options;

  for (const [event, answered] of [['start', false], ['success', true], ['error', true], ['finish', false]]) {
    options.router.on(event, () => {
      isAnswered = answered;
    });
  }
};

/**
 * Open a modal over the page on the screen without a request, as if the server answered with the
 * component and the props. The route of the modal still answers when the browser loads its URL.
 */
const openModal = (url, component, { props = {}, headers = {} } = {}) => {
  if (!context) {
    throw new Error('Set up Inertia Modal first, with the `modal` plugin in Vue or `setupModal()` in React.')
  }

  const { router, page: currentPage } = context;
  const visit = {
    preserveScroll: true,
    // Inertia asks this with the page that it is about to show, which has these options as well.
    // The history of the browser can't store a function.
    preserveState: (nextPage) => {
      delete nextPage.preserveState;
      forgetModalState(currentPage(), nextPage);

      return true
    },
    // Inertia calls this before it reads the rest, once earlier changes to the page are done.
    props: () => {
      const page = currentPage();
      const modal = { key: newKey(), component, props, baseUrl: backdropURL(page) };
      // Like Inertia's visits, this takes the route objects of Laravel Wayfinder as well.
      const answer = { component, url: withoutOrigin(url.url ?? url), props: { errors: {}, _modal: modal } };
      const { props: nextProps, ...next } = applyBackdrop(page, answer, headers);

      // Only responses need this.
      takeNewModal(modal);
      Object.assign(visit, next);

      return nextProps
    },
  };

  // A visit that is still on its way would replace this modal once it arrives. Its `onCancel` may
  // open a modal as well. One that has its answer did not fail, such as a form that was saved.
  if (!isCancelling && !isAnswered) {
    isCancelling = true;

    try {
      router.cancelAll({ async: false, prefetch: false });
    } finally {
      isCancelling = false;
    }
  }

  const closing = whileClosing();

  closing ? closing.then(() => router.push(visit)) : router.push(visit);
};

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
  if (latest?.key !== key) {
    const loading = { key, promise: resolveComponent(name, page) };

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
  const url = partLoadedFrom(page) ?? leftOutBy(page.props._modal) ?? backdropURL(page);
  const { pathname } = new URL(url, window.location.href);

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

    if (!page.props._modal) {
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

  const refreshList = (page, nextPage, name) => {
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
     * Prepare the lists of a page before it is on the screen. `loadsAgain` tells whether it is
     * the page behind a modal, which loads again when the modal closes or asks for that.
     */
    update(page, nextPage, loadsAgain) {
      for (const [name, scrollProp] of Object.entries(nextPage.scrollProps ?? {})) {
        const shown = page.scrollProps?.[name];

        // A partial response leaves out what it did not load again.
        if (scrollProp !== shown) {
          loadsAgain ? refreshList(page, nextPage, name) : followList(page, nextPage, name);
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

const LOADED = Symbol('loaded');

/**
 * Remember which props a response has itself, before the ones on the screen are added.
 */
const rememberLoaded = (response, props) => Object.assign(response, { [LOADED]: props });

const pick = ({ only, except, reset }, belongs) => ({
  only: only.filter(belongs),
  except: except.filter(belongs),
  reset: reset.filter(belongs),
});

const namesOf = ({ only, reset }) => [...new Set([...only, ...reset])];

const namesProps = (visit) => namesOf(visit).length > 0;

/**
 * What a partial visit asks for of the page behind the modal, and of the modal itself.
 */
const splitVisit = (visit) => {
  const ofPage = pick(visit, (name) => !isModalPath(name));
  const ofModal = pick(visit, isModalPath);

  if (namesProps(visit)) {
    return { ofPage: namesProps(ofPage) && ofPage, ofModal: namesProps(ofModal) && ofModal }
  }

  // This asks for everything of the page, and for nothing of the modal.
  if (visit.except.includes('_modal')) {
    return { ofPage: { ...ofPage, except: ['_modal', ...ofPage.except] }, ofModal: false }
  }

  return { ofPage: ofPage.except.length > 0 && ofPage, ofModal: ofModal.except.length > 0 && ofModal }
};

/**
 * The parameters with the page that `<InfiniteScroll>` asks for. The URL of the modal may
 * already have the same parameter with the same value, for a list in the modal itself.
 */
const scrollParameters = (visit, page) => visit.headers[MERGE_INTENT_HEADER]
  ? visit.only.map((name) => page.scrollProps?.[name]?.pageName)
  : [];

/**
 * The URL to load props of the page behind the modal from. Visits like `router.reload()` go
 * to the URL of the modal, so apply the changes that the visit makes to its parameters to
 * the URL of the page, such as a new filter or the next page of `<InfiniteScroll>`.
 */
const urlOfBackdrop = (visit, page, currentURL) => {
  const url = new URL(backdropURL(page), currentURL);
  const current = new URL(currentURL);
  const pages = scrollParameters(visit, page);

  for (const name of new Set([...current.searchParams.keys(), ...visit.url.searchParams.keys()])) {
    const isUnchanged = hasSameValues(visit.url, current, name) && !pages.includes(name);
    const isRemoved = !visit.url.searchParams.has(name);

    // A parameter that is removed can also be one of the modal itself, which the page does
    // not have or has with another value.
    if (isUnchanged || (isRemoved && !hasSameValues(url, current, name))) {
      continue
    }

    copyValues(url, visit.url, name);
  }

  return url.href
};

/**
 * The URL of the modal after the page behind it moved to another URL, such as with a filter.
 * It only changes when it has the same parameter. A visit that goes back to the value in the
 * URL of the modal would otherwise look the same as one without data.
 */
const followBackdrop = (modalURL, from, to) => {
  const [url, before, after] = [modalURL, from, to].map((href) => new URL(href, window.location.href));
  const changed = [...new Set(url.searchParams.keys())].filter((name) => !hasSameValues(before, after, name));

  changed.forEach((name) => copyValues(url, after, name));

  return changed.length > 0 ? `${url.pathname}${url.search}${url.hash}` : modalURL
};

/**
 * Whether the visit loads the modal on the screen again, or a part of it or the page behind it,
 * unlike one that closes the modal or leads to another one.
 */
const isReload = (visit, page, currentURL) => {
  if (!page?.props._modal || !backdropURL(page) || visit.prefetch || visit.method !== 'get' || visit.headers[CLOSE_HEADER]) {
    return false
  }

  const current = new URL(currentURL);
  const backdrop = new URL(backdropURL(page), currentURL);

  if (visit.url.pathname !== current.pathname) {
    return false
  }

  // `<InfiniteScroll>` and the package itself only load a list again.
  if (backdrop.pathname !== current.pathname || visit.headers[BACKDROP_HEADER] || visit.headers[MERGE_INTENT_HEADER]) {
    return true
  }

  // Only its parameters tell the modal apart from its page, such as `/users?edit=1`.
  return (!isSameURL(visit.url, backdrop) || isSameURL(current, backdrop))
    && [...current.searchParams.keys()].every((name) => backdrop.searchParams.has(name) || hasSameValues(visit.url, current, name))
};

/**
 * Where a visit finds the page behind the modal that it is for. What the modal asks for while
 * another page is about to show there is for that page. The page on the screen still loads its
 * own deferred props and lists.
 */
const awaitedBy = (visit, page) => visit.deferredProps || visit.headers[BACKDROP_HEADER] || visit.headers[MERGE_INTENT_HEADER]
  ? undefined
  : awaitedURL(page);

/**
 * The modal, now that the page to show behind it loads from another URL.
 */
const moveAwaited = (modal, url) => modal.refresh?.url
  ? { ...modal, refresh: { ...modal.refresh, url } }
  : moveBackdrop({ props: { _modal: modal } }, url);

// The part of a visit that is for the page behind the modal, next to a part for the modal.
const PAGE_PART = Symbol('page part');

// Where a visit has the page behind the modal load from, while that is still on its way.
const PAGE_URL = Symbol('page url');

/**
 * Loads props of the page behind a modal from the URL of that page, since the response of a
 * modal only has the modal. Inertia requests them from the URL in the address bar, which is
 * the one of the modal.
 */
const createPageProps = ({ router, page: currentPage }) => {
  // What a visit asks for of the page, by the page that Inertia makes of its response.
  const askedOfPage = new WeakMap();

  // What visits asked for, while the responses of the modal left it out.
  const missing = [];

  // The parts of visits for the page that are loading.
  const loadingParts = new Set();

  /**
   * Load a part of the page next to a visit, without what that visit already takes care of.
   */
  const load = (url, options) => router.visit(url, {
    ...options,
    async: true,
    preserveScroll: true,
    preserveState: true,
    preserveErrors: true,
    // Keeps the flash data of the page, without firing its event again.
    deferredProps: true,
  });

  const loadMissing = () => {
    // The page may have been requested before the visit changed something, so load these after it.
    if (needsPage(currentPage())) {
      return
    }

    const { props } = currentPage();
    const isMissing = (name) => valueAt(props, name) === undefined;

    for (const { loadsPage, ...asked } of missing.splice(0)) {
      // The page that loaded with the data of the visit only leaves out some, such as optional props.
      const options = loadsPage ? { ...asked, only: asked.only.filter(isMissing), reset: asked.reset.filter(isMissing) } : asked;

      // Without a modal, the page was loaded from its own URL.
      if (props._modal && (!loadsPage || namesProps(options))) {
        load(window.location.href, {
          ...options,
          // Another modal opened over the page in the meantime. Its visit is about to succeed.
          onCancel: () => missing.push(options),
        });
      }
    }
  };

  const loadPart = (part) => load(part.url, {
    ...part.options,
    onCancelToken: ({ cancel }) => {
      part.cancel = cancel;
    },
    onStart: (visit) => {
      part.sentTo = visit.headers[BACKDROP_HEADER]?.url;
      loadingParts.add(part);
    },
    onFinish: () => loadingParts.delete(part),
  });

  /**
   * Cancel the parts that the visit loads with other data, such as the next filter, or an
   * earlier answer could arrive after the one to this visit. The app can only cancel the visit
   * that such a part belongs to until that one has its own answer.
   */
  const cancelOutdatedParts = (visit) => {
    const names = namesOf(visit);

    for (const part of loadingParts) {
      const partNames = namesOf(part.options);

      if (part.sentTo !== visit.headers[BACKDROP_HEADER].url && partNames.length > 0 && partNames.every((name) => names.includes(name))) {
        part.cancel();
      }
    }
  };

  // Let the callbacks of the visit run first.
  router.on('success', () => queueMicrotask(loadMissing));

  // Not before the visit starts, since the app may still refuse it.
  router.on('start', ({ detail: { visit } }) => {
    if (visit.headers[BACKDROP_HEADER]) {
      cancelOutdatedParts(visit);
    }

    if (visit[PAGE_PART]) {
      loadPart(visit[PAGE_PART]);
    }

    if (visit[PAGE_URL]) {
      router.replaceProp('_modal', (modal) => moveAwaited(modal, visit[PAGE_URL]));
    }
  });

  router.on('finish', ({ detail: { visit } }) => {
    if (visit.cancelled || visit.interrupted) {
      visit[PAGE_PART]?.cancel?.();
    }
  });

  return {
    /**
     * Send a visit to where its props come from. May return a function to call with the page
     * that Inertia makes of the response.
     */
    request(visit) {
      const shown = currentPage();
      const awaited = awaitedBy(visit, shown);
      const page = awaited === undefined
        ? shown
        : { ...shown, props: { ...shown.props, _modal: { ...shown.props._modal, backdropURL: awaited } } };
      const currentURL = window.location.href;
      const { [BACKDROP_HEADER]: given, ...headers } = visit.headers;
      const { ofPage, ofModal } = splitVisit(visit);
      const reloads = isReload(visit, page, currentURL);

      // Inertia follows a redirect to a URL with a fragment by a visit with all options of the
      // one that led there, which already went to the page.
      const isRedirected = given?.visitedURL !== undefined && given.visitedURL !== visit.url.href;
      const givenURL = typeof given === 'string' ? given : undefined;

      visit.headers = headers;
      delete visit[PAGE_PART];
      delete visit[PAGE_URL];

      if (!ofPage || isRedirected) {
        return
      }

      if (reloads && awaited !== undefined) {
        const url = urlOfBackdrop(visit, page, currentURL);

        // The page loads again with the data of the visit, such as a filter. That stays out of
        // the URL of the modal, unless the visit is for the modal as well.
        if (!isSameURL(url, backdropURL(page))) {
          visit[PAGE_URL] = url;
          visit.url = ofModal ? visit.url : new URL(followBackdrop(currentURL, backdropURL(page), url), currentURL);

          return (nextPage) => askedOfPage.set(nextPage, { ...ofPage, loadsPage: true })
        }
      }

      // Load what the response leaves out after it, for a visit that is only sent once, such as
      // a form. Also while the page is still on its way, which may have older data.
      if (!reloads || awaited !== undefined) {
        return (nextPage) => askedOfPage.set(nextPage, ofPage)
      }

      if (ofModal) {
        const { preserveUrl, replace, showProgress } = visit;

        visit[PAGE_PART] = { url: visit.url.href, options: { ...ofPage, headers, preserveUrl, replace, showProgress } };
        Object.assign(visit, ofModal);

        return
      }

      const keepsPage = (nextPage) => nextPage.component === currentPage().component;

      visit.headers = {
        ...headers,
        [BACKDROP_HEADER]: {
          url: givenURL ?? urlOfBackdrop(visit, page, currentURL),
          requestedAt: backdropURL(page),
          openedOver: page.props._modal.openedOver,
          visitedURL: visit.url.href,
          // `<InfiniteScroll>` leaves the URL alone, for example.
          preserveUrl: visit.preserveUrl || givenURL !== undefined,
        },
      };
      visit.preserveScroll ||= keepsPage;
      visit.preserveState ||= keepsPage;
    },

    /**
     * Whether the page behind the modal gets the URL that a part of it was loaded from. Like on
     * any page, later reloads only keep the data of a visit when it became a part of the URL.
     */
    movesPage: ({ url, requestedAt, preserveUrl }) => !preserveUrl
      // A visit without data, such as for a slow deferred prop, says nothing about a filter
      // that was applied since.
      && (!isSameURL(url, requestedAt) || isSameURL(backdropURL(currentPage()), requestedAt)),

    /**
     * Look for props that the visit asked for, while the response of the modal leaves them
     * out. With validation errors, nothing has changed. A shared prop counts as loaded, also
     * when the page adds something to it: it may have a flash message, which is only sent once.
     */
    update(nextPage) {
      const loaded = nextPage[LOADED];
      const asked = askedOfPage.get(nextPage);

      delete nextPage[LOADED];

      if (!loaded || !asked || hasErrors(nextPage)) {
        return
      }

      const isMissing = (name) => valueAt(loaded, name) === undefined;
      const leftOut = { ...asked, only: asked.only.filter(isMissing), reset: asked.reset.filter(isMissing) };

      // A poll may ask for the same props again, before the page is there.
      const isKnown = missing.some((options) => JSON.stringify(options) === JSON.stringify(leftOut));

      if (!isKnown && (namesProps(asked) ? namesProps(leftOut) : asked.except.includes('_modal'))) {
        missing.push(leftOut);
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

/**
 * Whether the user still sees the page that a response was for. The page behind a modal that
 * was opened directly may have arrived since, while the modal stays open.
 */
const isStillShown = (page, latest) => page.component === latest.component
  || (page.props._modal?.key !== undefined && page.props._modal.key === latest.props._modal?.key);

/**
 * Hook into Inertia's visits, so that a modal opens over the page on the screen and
 * closes back to it. The framework adapter passes:
 *
 * - `router` and `http`: Inertia's router and HTTP client, as the adapter exports them.
 * - `page()`: the whole page on the screen, without the reactivity of the framework, or
 *   nothing before the app mounts.
 * - `onModalChange(callback)`: call back when the modal of the page changes, also on a
 *   visit that replaces the history entry, for which Inertia fires no event.
 * - `closeModal()`: close the modal on the screen.
 */
const followVisits = ({ router, http, page: currentPage, onModalChange, closeModal }) => {
  const infiniteScroll = createInfiniteScroll({ router, page: currentPage });
  const pageProps = createPageProps({ router, page: currentPage });
  const backdropLoader = createBackdropLoader({ router, page: currentPage, onModalChange });
  const track = () => {
    trackEntry(Boolean(currentPage()?.props._modal?.component));

    if (!backdropLoader.isLeaving()) {
      rememberModal(currentPage());
    }
  };

  router.on('before', ({ detail: { visit } }) => {
    if (backdropLoader.isLoading(visit)) {
      return
    }

    const onAnswer = pageProps.request(visit);
    const modal = currentPage()?.props._modal;

    if (modal && visit.method !== 'get') {
      visit.headers[REDIRECT_HEADER] = onThisOrigin(closeURL(modal));
    }

    if (reloadsModal(visit, currentPage())) {
      visit.headers[RELOAD_HEADER] = 'true';
    }

    preserveByDefault(visit, currentPage);

    if (onAnswer) {
      whenAnswered(visit, onAnswer);
    }
  });

  const onResponse = (response, headers, requestedFrom) => {
    const page = currentPage();

    if (CLOSE_HEADER.toLowerCase() in response.headers) {
      closeModal();
      response.headers['x-inertia'] = 'true';

      return readLazily(response, () => unchanged(currentPage()))
    }

    if ('x-inertia-modal' in response.headers) {
      const { data } = response;

      // Inertia shows one response after the other, and reads this one when it is its turn.
      // The page behind the modal may have changed by then, such as a list that got longer.
      // When it is another page by then, Inertia drops a late response by its old component.
      readLazily(response, () => {
        const latest = currentPage();
        const backdrop = page && !isStillShown(page, latest) ? page : latest;
        const answer = parse(data);
        const { props } = answer;

        giveKey(answer, headers, requestedFrom);

        // The modal asked for this before the page behind it arrived. The page had the component
        // of the modal until then, and Inertia ignores a late response for another component.
        if (backdrop === latest && answer.component === latest.props._modal?.openedAs && isSamePath(answer.url, latest.url)) {
          answer.component = latest.component;
        }

        return rememberLoaded(applyBackdrop(backdrop, answer, headers), props)
      });
      response.headers['x-inertia'] = 'true';
    } else if ('x-inertia' in response.headers && page?.props._modal) {
      response.data = parse(response.data);
      response.data.props._modal ??= leaveOutModal(response.data.url);
    }

    return response
  };

  sendToPages({ http, page: currentPage, backdropLoader, onResponse });
  setOpener({ router, page: currentPage });

  router.on('beforeUpdate', ({ detail: { page: nextPage } }) => {
    const page = currentPage();
    const newModal = takeNewModal(nextPage.props._modal);

    if (newModal) {
      nextPage.props._modal = newModal;
    }

    if (isRedirectedDirectly(nextPage.props._modal)) {
      nextPage.props._modal = { ...nextPage.props._modal, key: newKey() };
    }

    const leftOutAt = leftOutBy(nextPage.props._modal);
    const part = takePartOfPage(nextPage);

    if (leftOutAt !== undefined) {
      // A visit may load a part of another page while it stays at the URL of the modal. The
      // modal is then still open.
      const staysOpen = nextPage.url === page.url && !isSameURL(leftOutAt, page.url)
        && nextPage.component === page.component;

      nextPage.props._modal = staysOpen ? page.props._modal : null;
    }

    if (part && page.props._modal) {
      const isMoved = pageProps.movesPage(part);

      nextPage.url = isMoved ? followBackdrop(page.url, backdropURL(page), part.loadedFrom) : page.url;
      nextPage.props._modal = isMoved ? moveBackdrop(page, part.loadedFrom) : page.props._modal;
    }

    // The history entry also has the modal in it.
    if (nextPage.props._modal) {
      nextPage.encryptHistory ||= page.encryptHistory;
    }

    forgetModalState(page, nextPage);

    const closesModal = Boolean(page.props._modal && !nextPage.props._modal);
    const isRefreshed = Boolean(page.props._modal?.refresh && !nextPage.props._modal?.refresh);

    pageProps.update(nextPage);
    infiniteScroll.update(page, nextPage, closesModal || isRefreshed);

    // Inertia loads the component of the page now, before it shows the page. Loading the one
    // of the modal at the same time shows them together.
    if (nextPage.props._modal?.component) {
      loadModal(nextPage.props._modal, nextPage);
    }
  });

  // No event tells about every change: Inertia only reports a visit that adds a history entry
  // with `navigate`, and the modal stays the same when only its URL changes, or its backdrop.
  router.on('navigate', track);
  router.on('success', track);
  router.on('clientVisit', track);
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

let page;
const modalListeners = new Set();

/**
 * The page on the screen, or nothing before `setupModal()`. Inertia's React adapter only
 * gives the page through React context, so it comes from `<Modals>` as React renders it,
 * and from Inertia's events when React has to wait before it can render the page.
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
  const modalChanged = nextPage?.props?._modal !== page?.props?._modal;

  page = nextPage;

  if (modalChanged) {
    modalListeners.forEach((callback) => callback());
  }
};

/**
 * Take the page that `<Modals>` rendered. React renders copies of the page that Inertia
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
 * come after the page rendered, so `<Modals>` passes on the page sooner, where it is rendered.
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

// A dialog may take a few frames to start its animation, such as Vue's `<Transition>`.
const IDLE_FRAMES = 3;

// For a page that keeps animating.
const TIMEOUT = 2000;

const animations = () => document.getAnimations?.() ?? [];

const isRunning = (animation) => animation.playState === 'running'
  && animation.effect?.getComputedTiming().endTime !== Infinity;

// Inertia's progress bar is there but hidden while a modal animates out.
const isVisible = ({ target }) => target.checkVisibility?.() ?? true;

// A tab in the background gets no frames.
const nextFrame = () => new Promise((resolve) => {
  const timeout = setTimeout(resolve, 100);

  window.requestAnimationFrame(() => {
    clearTimeout(timeout);
    resolve();
  });
});

/**
 * Wait until everything on the page that starts to animate from now on is done. An animation in
 * JavaScript changes the style of an element with every frame.
 */
const afterAnimations = async () => {
  // A dialog may pause an animation, or keep it once it is done, and play it again to close.
  const before = new Set(animations().filter(isRunning));
  const until = performance.now() + TIMEOUT;
  let isStyled = false;

  const observer = window.MutationObserver && new window.MutationObserver((changes) => {
    isStyled ||= changes.some(isVisible);
  });

  observer?.observe(document, { attributeFilter: ['style'], subtree: true });

  for (let idle = 0; idle < IDLE_FRAMES && performance.now() < until;) {
    await nextFrame();

    const isAnimating = isStyled || animations().some((animation) => !before.has(animation) && isRunning(animation));

    idle = isAnimating ? 0 : idle + 1;
    isStyled = false;
  }

  observer?.disconnect();
};

/**
 * Turn a plain `false` into a callback. Inertia also uses `false` when a visit does not have
 * the option, which is why visits that close a modal keep the page then.
 */
const explicitFalse = (options, name) => options[name] === false && { [name]: () => false };

/**
 * Decide when the modal of the page shows, apart from how a framework renders it. The
 * framework calls `update()` whenever the modal of the page changes.
 *
 * - `router` and `progress`: Inertia's router and progress bar, as the adapter of the framework
 *   exports them.
 * - `modal()`: the modal of the page.
 * - `render(modal)`: render the modal, or nothing for `null`.
 * - `show(visible)`: show or hide the modal that is rendered, such as with a transition.
 * - `afterRender(callback)`: run the callback once the framework rendered the modal.
 */
const createModalController = ({ router, progress, modal, render, show, afterRender }) => {
  let closedKey;
  let isRendered = false;

  // Removes the modal that is animating out.
  let finishHiding;

  // Cancels the visit that `close()` started.
  let cancelClosing;

  // Whether a visit is on its way that sends something, such as a form.
  let isSending = false;

  for (const [event, started] of [['start', true], ['finish', false]]) {
    router.on(event, ({ detail: { visit } }) => {
      if (!visit.async) {
        isSending = started && visit.method !== 'get';
      }
    });
  }

  const isClosed = () => closedKey !== undefined && closedKey === modal()?.key;

  const remove = () => {
    isRendered = false;
    finishHiding = undefined;
    render(null);
  };

  /**
   * Hide the modal, and remove it once it has animated out.
   */
  const hide = () => {
    if (!isRendered || finishHiding) {
      return show(false)
    }

    const hidden = new Promise((resolve) => {
      const finish = finishHiding = () => {
        if (finishHiding === finish) {
          remove();
        }

        resolve();
      };

      afterAnimations().then(finish);
    });

    show(false);

    return hidden
  };

  const update = () => {
    const current = modal();

    if (!current?.component) {
      // The user may go back to a modal that stayed in the browser history.
      closedKey = undefined;

      return hide()
    }

    // A response may still change the props of a modal that is closing.
    if (isClosed()) {
      return
    }

    closedKey = undefined;
    finishHiding = undefined;
    isRendered = true;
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
   * Run the callback after the visit that is on its way, or the one that interrupts it.
   */
  const afterVisit = (callback) => {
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
   * data while the modal was open, and drop the modal from the browser history.
   *
   * Tells whether the visit started. The modal opens again when it fails.
   */
  const visitPageBehind = (current, options) => {
    const { key } = current;
    const url = closeURL(current);
    let before;
    const stopListening = router.on('before', (event) => {
      before = event;
    });

    router.visit(url, dropModal(url, {
      ...options,
      ...explicitFalse(options, 'preserveState'),
      ...explicitFalse(options, 'preserveScroll'),
      headers: { ...options.headers, [CLOSE_HEADER]: 'true' },
      onFinish: (visit) => {
        visit.interrupted ? afterVisit(() => reopen(key)) : reopen(key);

        return options.onFinish?.(visit)
      },
    }, closeURLs(current)[0]));

    stopListening();

    // Inertia fires no event when the `onBefore` callback cancels the visit.
    if (!before || before.defaultPrevented) {
      return false
    }

    closedKey = key;

    return true
  };

  /**
   * Hold back the answer to a request until the modal is hidden. The progress bar of Inertia only
   * shows when the answer takes longer than that.
   */
  const holdAnswer = async (request, hidden, showProgress = true) => {
    let isAnswered = false;
    const answered = () => {
      isAnswered = true;
    };

    request.then(answered, answered);

    // The modal hides right after the visit started.
    await null;
    await hidden();

    if (!isAnswered && showProgress) {
      progress.reveal(true);
    }

    return request
  };

  /**
   * Close the modal. The page behind it loads while the modal animates out, and shows after that.
   *
   * The modal stays open when the visit is cancelled, and opens again when it fails.
   *
   * With `refresh: false`, the page shows as it is when it can, without loading again. This is
   * often a callback, such as `onSuccess: close`, so it may also get anything else.
   *
   * @param {{ refresh?: boolean, visitOptions?: import('@inertiajs/core').VisitOptions }} options
   */
  const close = (options) => {
    const { refresh = true, visitOptions = {} } = options ?? {};
    const current = modal();

    if (!current || isClosed()) {
      return
    }

    let hidden;

    const visit = () => visitPageBehind(modal(), {
      ...visitOptions,
      // These are for the refresh, and would have the page load even without one.
      ...(!refresh && { only: [], except: [], reset: [] }),
      headers: {
        ...visitOptions.headers,
        [HOLD_HEADER]: (request) => holdAnswer(request, () => hidden, visitOptions.showProgress),
        ...(!refresh && { [KEEP_HEADER]: true }),
      },
      showProgress: false,
      onCancelToken: (token) => {
        cancelClosing = token.cancel;
        visitOptions.onCancelToken?.(token);
      },
    });

    // Let a request go through that the modal just sent, such as to delete something.
    if (isSending) {
      closedKey = current.key;
      hidden = hide();
      afterVisit(() => isClosed() && closedKey === current.key && (visit() || reopen(current.key)));
    } else if (visit()) {
      hidden = hide();
    }
  };

  /**
   * Close the modal without waiting until it has animated out. With options, this takes over from
   * a `close()` before it. Pass `replace: false` to keep the modal in the browser history.
   *
   * @param {import('@inertiajs/core').VisitOptions} options
   */
  const leave = (options = {}) => {
    const current = modal();

    if (!current) {
      return remove()
    }

    if (isClosed()) {
      if (!Object.keys(options).length) {
        return finishHiding?.()
      }

      cancelClosing?.();
    }

    visitPageBehind(current, options) ? remove() : reopen(current.key);
  };

  return { update, close, leave }
};

// The modal to render, whether it shows, and how often a modal was rendered. Only changes
// in the browser, since the controller only runs from the layout effects of `<Modals>`.
let state = { modal: null, show: false, renders: 0 };
const listeners = new Set();

const setState = (changes) => {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
};

const controller = createModalController({
  router,
  progress,
  modal: () => currentPage()?.props?._modal,
  render: (modal) => setState(modal ? { modal, renders: state.renders + 1 } : { modal }),
  show: (visible) => setState({ show: visible }),
  // React renders the modal right after the layout effect that changed it.
  afterRender: (callback) => setTimeout(callback),
});

const subscribe$1 = (listener) => {
  listeners.add(listener);

  return () => listeners.delete(listener)
};

const snapshot = () => state;

/**
 * Start with the modal of the first page, when Inertia already loaded its component. HTML from
 * a server has the modal in it, and has to match what renders first.
 */
const startWith = (modal) => {
  state = { modal, show: isServerRendered(), renders: 1 };
};

const useModalState = () => {
  const browserState = useSyncExternalStore(subscribe$1, snapshot, snapshot);
  const page = usePage();

  // A server renders pages of many users, who must not see each other's modals, so it only uses
  // the page. It only shows a modal that was opened directly.
  return typeof window === 'undefined' && isDirect(page)
    ? { modal: page.props._modal, show: true, renders: 0 }
    : browserState
};

/**
 * The modal on the screen: whether it shows, the props of the modal of the page, and how to
 * close it. The props come from the page that React renders, like in Vue, so they are the same
 * on the server, and follow every page.
 */
const useModal = () => {
  const { show } = useModalState();
  const page = usePage();

  return { show, props: page.props._modal?.props, close: controller.close, leave: controller.leave }
};

/**
 * Renders a modal once its component is there. With `lazy()`, React would wait 300 ms before
 * it shows a component that it had to load. Inertia already `loaded` the one of a modal that
 * was opened directly.
 */
const LoadedModal = ({ modal, props, loaded }) => {
  const [loading] = useState(() => loaded?.key === modal.key ? loaded : loadModal(modal));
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
 * Keeps an error of what it renders, and the time that takes to load, away from the page.
 */
const Contained = ({ modal, renders, children }) => createElement(
  ModalBoundary,
  { modal, renders },
  createElement(Suspense, { fallback: null }, children),
);

/**
 * Renders the modal of the page, inside the `wrapper` of the app if it has one.
 */
const Modals = ({ wrapper, loaded }) => {
  const page = usePage();
  const { modal, renders } = useModalState();
  const onPage = page.props._modal;

  // A server renders pages of many users, who must not see each other's modals. Layout
  // effects only run in the browser, so the modal only shows there.
  useLayoutEffect(() => {
    rendersPage(page);
  }, [page]);

  useLayoutEffect(() => {
    controller.update();
  }, [onPage]);

  // A server only has the component of a modal that Inertia loaded.
  if (!modal || (typeof window === 'undefined' && !loaded)) {
    return null
  }

  // Take the props from the page, so that new ones arrive at the same time as in `usePage()`
  // and `<Deferred>`. The modal above only has them after the layout effect.
  const { key, props } = onPage ?? modal;

  // React renders a new page before the layout effect above takes up its modal. Until then,
  // render no modal, rather than the previous one with the props of the new page. A modal
  // that the page no longer has stays while it leaves. A new key for every modal, so that it
  // starts with a fresh state.
  const content = key === modal.key && createElement(
    Contained,
    { key, modal, renders },
    createElement(LoadedModal, { modal, props, loaded }),
  );

  return wrapper ? createElement(Contained, { modal, renders }, createElement(wrapper, null, content)) : content
};

/**
 * Set up modals. Takes the element of Inertia's `App` and returns one that renders the modals
 * after the page. Call this once, in the `setup` or `withApp` callback of `createInertiaApp()`.
 * Modals load like the pages of the app, unless they get a `resolve` callback of their own.
 */
const setupModal = (app, { wrapper, resolve } = {}) => {
  // The `strictMode` option of Inertia puts the app in there.
  if (app?.type === StrictMode) {
    return cloneElement(app, null, setupModal(app.props.children, { wrapper, resolve }))
  }

  if (app?.type !== App) {
    throw new Error('setupModal() requires the element of Inertia\'s App itself, such as setupModal(<App {...props} />).')
  }

  const { initialPage, initialComponent, children: render = ({ renderPage }) => renderPage() } = app.props;

  setResolver(resolve, (name, page = currentPage()) => router.resolveComponent(name, page));

  if (typeof window !== 'undefined') {
    restoreModal(initialPage);
  }

  // The page of a modal that was opened directly has the component of the modal. The app may
  // load modals in another way than pages though.
  const loaded = isDirect(initialPage) && initialComponent && !resolve
    ? { key: initialPage.props._modal.key, component: initialComponent, promise: Promise.resolve(initialComponent) }
    : undefined;

  // A server sets up the app for every page it renders, but never visits one.
  if (typeof window !== 'undefined') {
    if (loaded) {
      startWith(initialPage.props._modal);
    }

    // A modal may already close in a layout effect, which React runs before the one of `<Modals>`.
    showsPage(initialPage);
    followVisits({ router, http, page: currentPage, onModalChange, closeModal: controller.close });
    followPages(router);
  }

  // Modals use the page through React context, like `usePage()` and `<Deferred>` do, which
  // only works inside Inertia's app.
  return cloneElement(app, null, (page) => createElement(
    Fragment,
    null,
    // The page behind a modal that was opened directly is not there at first.
    isDirect(page) ? null : render(page),
    createElement(Modals, { wrapper, loaded }),
  ))
};

// The URL only changes with the page, which renders again then.
const subscribe = () => () => {};

/**
 * The URL of the page itself, also while a modal is open over it. `usePage().url` and the address
 * bar have the one of the modal then.
 */
const usePageUrl = () => {
  const page = usePage();

  return useSyncExternalStore(subscribe, () => pageURL(page), () => serverPageURL(page))
};

export { modalData, openModal, setupModal, useModal, usePageUrl };
