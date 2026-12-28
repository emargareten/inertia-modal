# Changelog

All notable changes to `inertia-modal` will be documented in this file.

## [Unreleased](https://github.com/emargareten/inertia-modal/compare/v5.3.0...HEAD)

Follow the [upgrade guide](UPGRADE.md#from-v5-to-v6) when you come from v5.

### Breaking Changes

- Removed `forceBase()`. Use `refreshPage(base: true)` instead.
- Removed `openDirectly()`. Use `withBasePage()` instead.
- Removed `modalData()`. Write the full name instead, such as `'_modal.props.stats'`.
- A modal with `refreshPage(base: true)` now closes to the base page as it is on the screen, like other modals do. A filter that was set while the modal was open stays.

## [v5.3.0](https://github.com/emargareten/inertia-modal/compare/v5.2.1...v5.3.0) - 2026-12-28

### Deprecated

- `modalData()`, which goes away in v6. Write the full name instead, such as `'_modal.props.stats'` for `modalData('stats')` and `'_modal.props'` for `modalData()`.

## [v5.2.1](https://github.com/emargareten/inertia-modal/compare/v5.2.0...v5.2.1) - 2026-12-27

### Fixed

- `close({ refresh: false })` no longer loads the page behind the modal again when the `visitOptions` have `only`, `except` or `reset`.

## [v5.2.0](https://github.com/emargareten/inertia-modal/compare/v5.1.0...v5.2.0) - 2026-12-27

### Added

- `openModal()`, which opens a modal without a request, for modals that need nothing from the server.
- `Modal::close()`, which closes a modal from the server, such as after deleting what it shows.
- `close({ refresh: false })`, which closes a modal without loading the page behind it again, such as for a "Cancel" button.
- `close({ visitOptions: { … } })`, which passes visit options on, like `leave()` does.
- `refreshPage(base: true)`, which always shows the base page behind a modal, and closes the modal to it.
- `withBasePage()` on a redirect, which is the new name of `openDirectly()`.

### Changed

- `close()` now also goes back to the page behind the modal, once the modal has animated out. Dialogs no longer need to call `leave()` for that, and the page loads during the animation. See the [upgrade guide](UPGRADE.md#from-v51-to-v52) if you call `close()` to only hide a modal.
- The page behind a modal loads only once when the modal closes while that page is still on its way.

### Deprecated

- `forceBase()` and `openDirectly()`, which go away in v6. Use `refreshPage(base: true)` and `withBasePage()` instead.

### Fixed

- A form with a remember key, such as `useForm('EditUser', { … })`, no longer starts with the input of a modal that was closed before.
- The history entry of a modal is now encrypted when only the page behind it asks for that, such as with the `inertia.encrypt` middleware.
- `Inertia::modal()` now accepts a class that implements `ProvidesInertiaProperties`, like `Inertia::render()`.
- A visit to the URL of the modal itself with `preserveState: true`, such as `router.get()` for a search, now keeps the modal as it is instead of opening it again.

## [v5.1.0](https://github.com/emargareten/inertia-modal/compare/v5.0.0...v5.1.0) - 2026-12-25

### Added

- `usePageUrl()`, which gives a page and its layout their own URL while a modal is open over them, such as for a tab or the active item of a menu.
- `openDirectly()` on a redirect, such as after logging in, which opens a modal over its own page instead of the page on the screen.

## [v5.0.0](https://github.com/emargareten/inertia-modal/compare/v4.4.0...v5.0.0) - 2026-12-24

When a modal URL is opened directly, the modal now shows first, and the browser then loads the page behind it. Follow the [upgrade guide](UPGRADE.md) when you come from v4.

### Breaking Changes

- Requires Laravel 12 or 13, and Inertia 3.12 for React.
- Modals render after the page, outside its layout. Remove `<Modal />` from your layout.
- In React, `setupModal()` takes the element of the app and returns the one to render.
- With server-side rendering, the server needs the Vue plugin or React's `setupModal()` as well.
- `redirect()` of `useModal()` is now `leave()`, and `refreshBackdrop()` is now `refreshPage()`.
- `baseURL()` is now `baseUrl()`, also as the argument of `assertModal()`. Calls to the old method name still work.
- The modal is now the `_modal` prop of the page instead of `modal`, so that pages and shared props can use that name.
- Every modal needs a base URL, also when it is only opened from a page.
- When a modal URL is opened directly, the response only has the modal, with its component as the page.
- Props of the page behind an open modal load from the URL of that page, through its own route and middleware. A filter of that page no longer ends up in the URL of the modal.
- A visit that names props of both the modal and the page behind it loads them in separate requests.
- `router.reload()` and polling without `only` or `except` no longer load the page behind a modal that uses `refreshPage()`.
- Removed the plain `inertia-modal` entry. Vue apps import from `inertia-modal/vue`.
- Removed the `exclude_shared_props` option and the config file, in favor of Inertia's `shareOnce()` for props that rarely change.

### Added

- A `wrapper` option for the Vue plugin and React's `setupModal()`: a component that renders around the modals, such as with the providers of the layout.
- `modalData()` without a name stands for all props of the modal, such as in `only: [modalData()]`.
- `leave()` accepts a plain `false` for `preserveState` and `preserveScroll`, to start the page from scratch or at the top.
- `assertModalProps()` for tests, which asserts the props of a modal, such as `->assertModalProps(fn (AssertableJson $props) => $props->where('user.id', 1))`.
- `assertModal()` can check the base URL of every modal, not only of one that is opened directly.
- The server renders modals that are opened directly, with server-side rendering.

### Changed

- A modal that is opened directly shows before the page behind it.
- A refresh keeps the page that was behind the modal and the modals beneath it, instead of going back to the base URL. So does the full page load after a deploy changed the assets.
- When the base URL of a modal that is opened directly redirects, the modal stays open over the page it leads to.
- `refreshPage()` keeps the scroll position and state of the page behind the modal.
- The browser only sends the `X-Inertia-Modal-Redirect` header, with the URL that the modal closes to, while a modal is open and in requests other than `GET`.

### Fixed

- Fixed the live props of the page behind a modal no longer updating once a modal opens.
- Fixed a modal that could not be closed when it opened by closing another modal to a URL that redirects to it, such as with `forceBase()`.
- Fixed `useModal()` in Vue giving the modal of another request on a server that renders several pages at the same time.
- Fixed big integers arriving as objects in modals, and in the page behind them, with Inertia's `preserve_big_integers` option.

## [v4.4.0](https://github.com/emargareten/inertia-modal/compare/v4.3.1...v4.4.0) - 2026-12-23

### Changed

- The `resolve` option of the Vue plugin and of React's `setupModal()` is now optional. Modals load like the pages of the app by default, also in apps without a `resolve` callback of their own.
- The component of a modal loads together with the page it opens over.

### Fixed

- Fixed modals in React appearing 0.3 seconds late the first time they open.

## [v4.3.1](https://github.com/emargareten/inertia-modal/compare/v4.3.0...v4.3.1) - 2026-12-22

### Fixed

- Fixed lists with `<InfiniteScroll>` losing a page that loads at the same moment as a modal opens over them.

## [v4.3.0](https://github.com/emargareten/inertia-modal/compare/v4.2.0...v4.3.0) - 2026-12-22

### Added

- React support: `setupModal()`, `<Modal>`, `useModal()` and `modalData()` from `inertia-modal/react`, with the same features as the Vue plugin.
- `inertia-modal/vue`, so that Vue and React apps import the package the same way. `inertia-modal` still works for Vue.

### Fixed

- Fixed lists with `<InfiniteScroll>` shrinking to one page for a moment, and scrolling along, when closing a modal over them. The list now stays on the screen while its pages load again in the background.
- Fixed `redirect({ preserveState: () => false })` bringing back what the page remembered, such as with `useRemember()`.
- Fixed `<InfiniteScroll>` behind a modal showing the same items twice when the URL of the modal has the same page parameter, such as `?page=2`.

## [v4.2.0](https://github.com/emargareten/inertia-modal/compare/v4.1.0...v4.2.0) - 2026-12-21

### Added

- `assertModal()` for tests, which asserts that a response shows a modal, optionally with its component and base URL, such as `$this->get('/users/1')->assertModal('Users/Show', '/users')`.

## [v4.1.0](https://github.com/emargareten/inertia-modal/compare/v4.0.0...v4.1.0) - 2026-12-21

### Added

- `modalData()`, which gives the name of a modal prop for partial visits and Inertia's components, such as `router.reload({ only: [modalData('stats')] })` for `modal.props.stats`.

## [v4.0.0](https://github.com/emargareten/inertia-modal/compare/v3.5.0...v4.0.0) - 2026-12-21

This release makes a modal behave like a part of the page behind it, while it keeps its own URL.

### Security

- Fixed a data leak with SSR, where the page of one visitor could include the modal of another visitor, with its props. All versions up to and including v3.5.0 are affected when the server renders pages with SSR.
- Fixed the page behind a modal skipping the global middleware of the application. The browser tells the server which page is behind the modal, so a user could have a modal render a page that only global middleware protects. A page that the browser chose now goes through all global middleware, like any other request. The base URL of a modal, which the application chose, only goes through the global middleware that cleans up the input.

### Breaking Changes

- Requires `@inertiajs/vue3` ^3.0.1.
- The page behind a modal now keeps its scroll position and state when a modal opens, and when closing the modal leads back to that page. It used to scroll to the top and be mounted again. The page still receives fresh props when the modal closes, but values copied from the props once, such as `ref(props.users)`, and `onMounted()` hooks are no longer renewed. Use `computed()` or `watch()` for these, or pass `redirect({ preserveState: () => false })` to mount the page again.
- Closing a modal through `redirect()` now drops it from the browser history, so the back button no longer opens it again. The page the modal was opened from is loaded and the browser steps back to its history entry. Pass `replace: false` to keep the modal in the history. Passing `replace: true` as a workaround is no longer needed. In browsers without the [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API), the modal stays in the history like before.
- The `preserveScroll` and `preserveState` options of a visit are now functions instead of `false` in Inertia's `before` and `start` events, unless the visit sets something other than `false`.
- The page behind a modal that is opened directly, or that uses `refreshBackdrop()`, only gets the query string of its own URL. It used to get the query parameters of the modal as well. The props of the modal still use the request of the modal.
- The server no longer renders modals with SSR. They open in the browser.
- The TypeScript definitions now apply to every import of the package, which may reveal type errors that went unnoticed.
- Reorganized the protected methods of the `Modal` class, and its `render()` method now declares that it returns a `Symfony\Component\HttpFoundation\Response`. This only affects applications that extend it.

### Changed

- Visits from a page without an open modal now send the URL of that page in the `X-Inertia-Modal-Redirect` header, so closing a modal does not depend on the `Referrer-Policy` of the application anymore.
- A modal that closes to the page behind it now closes to that page as it is on the screen. When props of the page were loaded with other data while the modal was open, such as a filter, closing visits the page with that data, which also takes the place of the history entry the modal was opened from. Modals that use `forceBase()` or close to a previous modal keep their close URL.

### Added

- Support for returning to the previous modal when closing a modal that was opened from it, by adding the `X-Inertia-Modal-Return` header to the link or visit. Without the header, closing still goes to the page beneath both modals.
- Support for a modal that has another modal as its base URL.
- Support for loading props of the page behind a modal while the modal is open, such as deferred props, infinite scroll and `router.reload({ only: ['users'] })`.

### Fixed

- Fixed the previous flash data firing again on partial modal reloads, such as `only: ['modal.props.item']`. The current flash is now only kept while loading deferred props, like in Inertia itself.
- Fixed props of the page behind a modal that use `Inertia::merge()` being duplicated or lost by partial visits that open or reload a modal.
- Fixed modal headers being written to the `headers` object passed to a link or visit, which could leave an outdated close URL on later visits that reuse the object.
- Fixed empty objects, such as `errors`, turning into empty arrays in modal responses.
- Fixed modals that are opened directly, or that refresh their backdrop, getting the URL of the page behind them or ignoring the URL resolver when the application uses a custom one.
- Fixed reloads and polling without `only` clearing the form of an open modal.
- Fixed partial visits that lead to another modal, such as closing a modal with `except`, giving the other modal the key of the modal on the screen. That modal could keep the state of the previous one, or stay hidden until the visit finished.
- Fixed prefetched modals opening over the page they were prefetched on, instead of the current page.
- Fixed modals opening again when a response arrives while they close, or when going back to a page after closing with `only` or `except`.
- Fixed modals disappearing when closing them is cancelled or fails.
- Fixed `<InfiniteScroll>` skipping items after closing a modal with `preserveState: true`.
- Fixed modals that can never be closed, because another modal uses them with `forceBase()`.
- Fixed close URLs with unencoded characters, such as Hebrew or Chinese, making every visit from a modal fail.
- Fixed opening a modal directly on a route without a session.
- Fixed modal props that read the route of the request, such as `fn () => request()->route('user')` or `Route::currentRouteName()`, getting the route of the page behind a directly opened modal.
- Fixed session changes and flashed data getting lost, and cookies being encrypted twice, when a modal is opened directly.
- Fixed the page behind a directly opened modal getting empty strings instead of `null` for empty query parameters, and the request of the modal from the `Request` facade. The current route of the `Route` facade is also the one of the modal again afterwards.
- Fixed `exclude_shared_props` ignoring props that are shared in dot notation, such as `auth.user` when excluding `auth`.
- Fixed a memory leak with SSR, where the server kept every application it rendered.

## v3.5.0 - 2026-09-15

### Fixed

- Fixed deferred props being requested over and over after a partial reload while a modal is open.

## v3.4.0 - 2026-07-06

### Fixed

- Fixed encrypted cookies not being readable for the page behind a modal that is opened directly.
- Fixed the page behind a modal that is opened directly getting the `modal` query parameter.

## v3.3.0 - 2026-06-30

### Fixed

- Fixed modals that are opened directly getting the URL of the page behind them.

## v3.2.0 - 2026-05-29

### Added

- Support for setting the page behind a modal by its controller action, with `baseAction()`.

## v3.1.0 - 2026-05-27

### Fixed

- Fixed validation errors of a form in a modal getting lost.

## v3.0.0 - 2026-05-25

This release modernizes `inertia-modal` for Inertia Laravel v3 and makes the package a thinner adapter around Inertia's native request, response, prop-resolution, and client merge behavior.

### Breaking Changes

- Requires Inertia Laravel ^3.0.3.
- Replaces the Axios-based frontend adapter with Inertia's native HTTP client. Applications no longer need to configure Axios for this package, but custom Axios interceptors will no longer affect modal responses.
- `with()` now follows Inertia's native `Response::with()` behavior. Array props are merged, string keys use `with($key, $value)`, and `ProvidesInertiaProperties` instances are appended for Inertia to resolve.
- Fresh modal navigations now generate a new modal key even when the previous modal key header is present. Sparse modal prop reloads still preserve the current key.

### Changed

- Updated the frontend adapter to use Inertia's native HTTP client instead of Axios.
- Modal responses now go through Inertia's native response pipeline so modal props can use current Inertia features such as deferred props, merge props, prepend/deep merge metadata, once props, rescued props, shared props, custom URL resolvers, and encrypted history.
- Direct modal URL visits now dispatch the configured backdrop URL through Laravel's router pipeline, including middleware, route model binding, route events, and normal response preparation.
- Modal component names now follow Inertia component conventions, including component transformers and PHP backed/unit enums.
- Modal keys now distinguish fresh modal navigations from sparse modal prop reloads so new modals do not inherit stale modal state.
- Frontend backdrop preservation now keeps modal partial responses sparse so Inertia's own client merge logic can apply append, prepend, match-on, and deep merge behavior.
- Drops the Laravel Mix setup from the documentation in favor of Vite/Laravel setup.

### Added

- Support for partial reloads and deferred modal prop requests using nested `modal.props.*` paths.
- Support for dot-notation modal props.
- Support for excluding expensive shared props from modal-only responses through the published config.
- Frontend tests for backdrop metadata handling and stale modal metadata pruning.
- Backend tests covering Inertia v3 metadata, component transformers, enum components, modal keys, direct modal visits, refreshed backdrops, partial reloads, custom URL resolvers, and encrypted history.
- TypeScript package definitions for the Vue plugin and `useModal()` composable.

### Fixed

- Fixed double-transforming already-transformed `X-Inertia-Partial-Component` headers during modal partial reloads.
- Fixed direct modal visits and refreshed backdrop responses returning untransformed modal component names when an Inertia component transformer is configured.
- Fixed stale modal merge, deferred, once, and scroll metadata leaking into newly opened modals.
- Fixed duplicated array items when modal props use Inertia merge metadata.
- Fixed direct modal visits bypassing base route middleware.
- Fixed partial modal responses losing Inertia history encryption or custom URL resolver behavior.
- Fixed modal-marked frontend responses without `props` from clearing the backdrop props.

### Removed

- Removed manual backend prop resolution that duplicated Inertia internals.
- Removed Axios-specific frontend assumptions.
