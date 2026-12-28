# Upgrade guide

## From v5 to v6

v6 removes what was deprecated in v5. The replacements work in v5.3 as well, so you can change these before you upgrade:

| Before | Now |
| --- | --- |
| `->refreshPage()->forceBase()` | `->refreshPage(base: true)` |
| `->forceBase()` | `->refreshPage(base: true)`, which also shows the base page behind the modal |
| `redirect(…)->openDirectly()` | `redirect(…)->withBasePage()` |
| `modalData('stats')` | `'_modal.props.stats'` |
| `modalData()` | `'_modal.props'` |

This finds them:

```bash
grep -rnE "forceBase\(|openDirectly\(|modalData" app resources routes tests
```

Then update the package:

```bash
composer require emargareten/inertia-modal:^6.0
```

## From v5.1 to v5.2

`close()` now also goes back to the page behind the modal, once the modal has animated out. Your dialogs keep working, and no longer need to call `leave()` after their animation:

```diff
-const { show, close, leave } = useModal()
+const { show, close } = useModal()

-<DialogContent @close-auto-focus="show || leave()">
+<DialogContent>
```

Only check places that call `close()` to hide a modal, and `leave()` some time after the animation: the modal is now gone by then.

## From v4 to v5

When a modal URL is opened directly, v5 shows the modal first, and the browser then loads the page behind it. Modals also no longer render in your layout.

Coming from v3? The page behind a modal now [keeps its state](README.md#keeping-it-up-to-date) when the modal opens and closes, and a closed modal no longer stays in the browser history. See [v4.0.0](CHANGELOG.md#v400---2026-12-21) for its other breaking changes.

### 1. Update the package

You need Laravel 12 or 13, and React apps need `@inertiajs/react` 3.12 or newer.

```bash
composer require emargareten/inertia-modal:^5.0
```

This finds most places to change in the next steps:

```bash
grep -rnE "useModal\(|refreshBackdrop|<Modal[ />]|inertia-modal['\"]|['\"]modal['\"]|modal\??\.(props|component|redirect)|props\.modal([^a-zA-Z]|$)|assertModal\(.*baseURL|Modal-Redirect" app resources tests
```

### 2. Change the setup

**React:** pass the app through `setupModal()`, instead of the first page.

```diff
 withApp(app, { page }) {
-  setupModal({ page })
-
-  return app
+  return setupModal(app)
 },
```

```diff
 setup({ el, App, props }) {
-  setupModal({ page: props.initialPage })
-  createRoot(el).render(<App {...props} />)
+  createRoot(el).render(setupModal(<App {...props} />))
 },
```

**Vue, if you import from plain `inertia-modal`:** import from `inertia-modal/vue`, also in your modals.

```diff
-import { useModal } from 'inertia-modal'
+import { useModal } from 'inertia-modal/vue'
```

**If you pass a `resolve` option:** remove it when your modals load like your pages. It's optional since v4.4, and server-side rendering leaves out modals that have it.

```diff
-app.use(modal, { resolve })
+app.use(modal)
```

**If your modals are in another folder than your pages:** the `resolve` callback of `createInertiaApp()` has to find them too. So does your root template, if it loads the component of the page with `@vite`.

**If you have an entry for server-side rendering, such as `ssr.js`:** add the plugin or `setupModal()` there as well.

**If `paths` in your `tsconfig.json` has `inertia-modal`:** change it to `inertia-modal/*`.

```diff
-"inertia-modal": ["./vendor/emargareten/inertia-modal"]
+"inertia-modal/*": ["./vendor/emargareten/inertia-modal/*"]
```

### 3. Remove `<Modal />` from your layout

Remove its import as well. The package now renders the modals itself, after the page.

```diff
 <main>
   <slot />
-  <Modal />
 </main>
```

Check what your modals used from the layout:

- **Providers**, such as the settings of a component library, or anything from `provide()` or a React context: move them into a component of their own, use that in your layout, and pass it as the [`wrapper`](README.md#using-your-layouts-providers) in your setup:

  ```js
  app.use(modal, { wrapper: Providers }) // Vue
  setupModal(app, { wrapper: Providers }) // React
  ```

- **A `<Teleport>` or portal** to an element of the layout: give it a target outside the layout, such as `body`.
- **CSS** that depends on an element of the layout: move the class to `body`, or to an element in the wrapper.

### 4. Rename what changed

| Where | v4 | v5 |
| --- | --- | --- |
| Modal components | `redirect()` of `useModal()` | `leave()` |
| Controllers | `->refreshBackdrop()` | `->refreshPage()` |
| Partial visits | `only: ['modal']` | `only: ['_modal']` |
| | `only: ['modal.props']` | `only: ['_modal.props']` |
| | `only: ['modal.props.stats']` | `only: ['_modal.props.stats']` |
| Page props | `page.props.modal` | `page.props._modal` |
| Tests | `->where('modal.props.user.id', 1)` | `->where('_modal.props.user.id', 1)` |
| | `->assertModal(baseURL: '/users')` | `->assertModal(baseUrl: '/users')` |

`close()` now goes back to the page by itself, so a dialog no longer has to call `redirect()` after its animation.

Look out for `->missing('modal')` in tests: it now always passes. Change it to `->missing('_modal')`.

The browser now decides where a modal closes to, so `modal.redirectURL` and `modal.redirectStack` are gone. Remove tests that check them, or use `->assertModal(baseUrl: '/users')` if they were about the base URL. To always close a modal to its base URL, use [`refreshPage(base: true)`](README.md#advanced).

Your controllers can still read that URL from the `X-Inertia-Modal-Redirect` header, but only while a modal is open, and no longer in a `GET` request. To close a modal after deleting something, use [`Modal::close()`](README.md#deleting-what-the-modal-shows). Setting the header on a visit no longer changes where the modal closes to.

In controllers, `->baseURL()` is now written `->baseUrl()`. The old spelling still works, since PHP ignores the case of method names.

If you extend the `Modal` class of the package, check your changes: what rendered the page behind it is gone.

### 5. Give every modal a base URL

A modal without `baseUrl()`, `baseRoute()` or `baseAction()` now always fails. Before, it only failed when its URL was opened directly. Search for `Inertia::modal(` and check that each one has a base URL.

### 6. Delete the config file, if you have one

The `exclude_shared_props` option is gone, so you can delete `config/inertia-modal.php`. For expensive shared props that rarely change, use Inertia's `shareOnce()`. Share the others as usual.

```php
Inertia::shareOnce('countries', fn () => Country::all());
```

### 7. Open your modals directly

The first response now only has the modal, and not the page behind it:

- A modal that reads props of that page with `usePage()` doesn't have them at first. Pass them to the modal itself.
- Tests that open a modal URL no longer get that page. Check the base URL instead, and request the page itself to test its props:

  ```diff
   $this->get('/users/1')
  -    ->assertInertia(fn ($page) => $page
  -        ->component('Users/Index')
  -        ->where('modal.component', 'Users/Show'));
  +    ->assertModal('Users/Show', '/users');
  ```

### What works differently

**When a modal is opened directly**

- After a refresh, the modal keeps the page that was behind it, instead of going back to its base URL. Check the pages that your modals open over:
  - A page that visits its own URL when it mounts, such as with `router.get()`, closes the modal. Use `router.reload({ only: ['users'], data: { ... } })` instead, with the names of the page's props.
  - A page that reads its filters from the address bar when it mounts finds the URL of the modal there. Pass them to the page as props instead, or read them from [`usePageUrl()`](README.md#getting-its-url).
- When the base URL redirects, the modal stays open over the page that it leads to.
- When the modal and the page both set a title with `<Head>`, the browser shows the one of the page.

**With `refreshPage()`**

- The modal shows first, and the browser then loads the page behind it again. The page keeps its scroll position and state, unless `base: true` brings another page or another filter.
- `router.reload()` and `usePoll()` without `only` or `except` no longer load the page behind.

**When the page behind loads props while a modal is open**

- They load from the URL of that page, through its own route and middleware, instead of through the modal.
- A filter no longer shows up in the URL of the modal, unless that URL already has the same parameter. To clear a filter, send an empty value instead of `undefined`.
- `router.reload()` with `except` only loads the side that you name a prop of. For example, `except: ['_modal.props.stats']` loads the other props of the modal, but no longer the page behind it.
- When a form names props of both the modal and the page, `onSuccess` runs before the ones of the page are there. If your code needs them, load them yourself:

  ```js
  form.put(url, {
    only: ['_modal.props'],
    onSuccess: () => router.reload({ only: ['users'], onSuccess: showTotal }),
  })
  ```
