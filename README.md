# Inertia Modal

[![Latest Version on Packagist](https://img.shields.io/packagist/v/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)
[![GitHub Tests Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/run-tests.yml?branch=master&label=tests&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3Arun-tests+branch%3Amaster)
[![GitHub Code Style Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/fix-php-code-style-issues.yml?branch=master&label=code%20style&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3A"Fix+PHP+code+style+issues"+branch%3Amaster)
[![Total Downloads](https://img.shields.io/packagist/dt/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)

Show a page of your Laravel and Inertia app in a modal, on top of the page that the user is on, with its own route, controller and URL. For Vue and React.

Link to it like to any other page:

```vue
<Link href="/users/1">Ann</Link>
```

Return `Inertia::modal()` instead of `Inertia::render()` from its controller:

```php
return Inertia::modal('Users/Show', ['user' => $user])->baseUrl('/users');
```

And use your own dialog in its component:

```vue
<ModalDialog :title="user.name">
  <p>{{ user.email }}</p>
</ModalDialog>
```

`ModalDialog` is [a short component](#the-dialog) that you write once, with a native `<dialog>` or any component library.

## Features

- **There is little to learn.** Modals open with Inertia's own `<Link>` and `router.visit()`. Forms, prefetching, deferred props, partial reloads, polling and infinite scroll keep working, in the modal and in the page behind it.
- **The page behind stays as it is.** It keeps its data, scroll position and state when a modal opens, and gets fresh props when the modal closes.
- **Every modal has a URL.** You can share it, refresh it or open it in a new tab, and the modal shows with its page behind it. After a refresh, that is the same page as before.
- **Modals can open from other modals**, and return to them.
- **The back button works as expected.** A modal that was closed doesn't open again.
- **You bring your own design.** Use your own markup or any component library, such as Headless UI or shadcn.
- **It's small.** About 10 KB of JavaScript (gzipped), with TypeScript types and without other packages.
- **Modals are easy to test**, with `assertModal()` and `assertModalProps()`.

The [example app](#example-app) is a small task tracker that uses most of this, in Vue and in React.

## Requirements

- PHP 8.2+ and Laravel 12 or 13
- Inertia v3 with Vue 3 or React 19. React needs `@inertiajs/react` 3.12 or newer.

Upgrading from v4? Follow the [upgrade guide](UPGRADE.md).

## Installation

Install the package with Composer, which includes the frontend code:

```bash
composer require emargareten/inertia-modal
```

Add an alias for the frontend code to `vite.config.js`:

```js
export default defineConfig({
  // ...
  resolve: {
    alias: {
      'inertia-modal': '/vendor/emargareten/inertia-modal',
    },
  },
})
```

With TypeScript, add it to `tsconfig.json` as well:

```json
{
  "compilerOptions": {
    "paths": {
      "inertia-modal/*": ["./vendor/emargareten/inertia-modal/*"]
    }
  }
}
```

Then set it up in the file that calls `createInertiaApp()`. If you use server-side rendering, do the same in your SSR entry, such as `ssr.js`.

### Vue

Add the `modal` plugin in `withApp`:

```js
import { modal } from 'inertia-modal/vue'

createInertiaApp({
  // ...
  withApp(app) {
    app.use(modal)
  },
})
```

### React

Pass the app through `setupModal()` in `withApp`:

```jsx
import { setupModal } from 'inertia-modal/react'

createInertiaApp({
  // ...
  withApp(app) {
    return setupModal(app)
  },
})
```

If you render more around the app, pass only the app itself: `<TooltipProvider>{setupModal(app)}</TooltipProvider>`.

<details>
<summary>If your app has a <code>setup</code> callback</summary>

Inertia ignores `withApp` then, so set it up in that callback instead. In Vue:

```js
setup({ el, App, props, plugin }) {
  createApp({ render: () => h(App, props) })
    .use(plugin)
    .use(modal)
    .mount(el)
},
```

In React:

```jsx
setup({ el, App, props }) {
  createRoot(el).render(setupModal(<App {...props} />))
},
```

</details>

## Usage

A modal works like any Inertia page: it has a regular route, a controller, and a component next to your pages. You link to it like to a page as well, and don't need `preserve-scroll` or `preserve-state` for that. Your layout isn't applied to it.

### The controller

Return `Inertia::modal()` instead of `Inertia::render()`:

```php
use Emargareten\InertiaModal\Modal;
use Inertia\Inertia;

public function show(User $user): Modal
{
    return Inertia::modal('Users/Show', ['user' => $user])->baseUrl('/users');
}
```

`baseUrl()` sets the page to show behind the modal when its URL is opened directly. Every modal needs one. For a named route or a controller action, there are two shortcuts: `baseRoute('users.index')` and `baseAction([UserController::class, 'index'])`.

### The dialog

Write your dialog once, and use it for all modals. It gets what it needs from `useModal()`, which works in every component inside a modal:

- `show`: whether the modal should be visible
- `close()`: only hides the modal, by setting `show` to `false`
- `leave()`: removes the modal, and goes back to the page that it was opened from
- `props`: the props of the modal

This one uses the `<dialog>` of the browser, which takes care of the focus. It also closes by itself on Escape and, in newer browsers, on a click outside (`closedby`), so its `close` event calls both `close()` and `leave()`. The classes are from Tailwind.

In Vue, `show` and `props` are refs:

```vue
<!-- Components/ModalDialog.vue -->
<script setup>
import { useModal } from 'inertia-modal/vue'
import { ref, watchEffect } from 'vue'

defineProps({ title: String })

const { show, close, leave } = useModal()
const dialog = ref()

watchEffect(() => {
  show.value ? dialog.value.showModal() : dialog.value.close()
}, { flush: 'post' })
</script>

<template>
  <dialog
    ref="dialog"
    :aria-label="title"
    closedby="any"
    class="m-auto w-full max-w-lg bg-white p-6 backdrop:bg-black/50"
    @close="close(); leave()"
  >
    <h2>{{ title }}</h2>
    <slot />
    <button type="button" @click="close">Close</button>
  </dialog>
</template>
```

In React, they are plain values:

```jsx
// Components/ModalDialog.jsx
import { useModal } from 'inertia-modal/react'
import { useEffect, useRef } from 'react'

export default function ModalDialog({ title, children }) {
  const { show, close, leave } = useModal()
  const dialog = useRef(null)

  useEffect(() => {
    show ? dialog.current.showModal() : dialog.current.close()
  }, [show])

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      closedby="any"
      className="m-auto w-full max-w-lg bg-white p-6 backdrop:bg-black/50"
      onClose={() => { close(); leave() }}
    >
      <h2>{title}</h2>
      {children}
      <button type="button" onClick={close}>Close</button>
    </dialog>
  )
}
```

You can use the dialog of any component library instead, such as Headless UI, Reka UI, Radix or shadcn. Open it with `show`, call `close()` when it asks to close, and `leave()` once it has closed. If a library puts its dropdowns or toasts in `body`, use its dialog as well, since a native `<dialog>` covers everything outside it.

`leave()` removes the modal at once. To animate the closing, call it when the animation is over, such as in `@after-leave` of a Vue `<Transition>`. The example app has an animated dialog with Headless UI, in [Vue](workbench/resources/js/vue/Components/ModalDialog.vue) and in [React](workbench/resources/js/react/Components/ModalDialog.jsx).

### The component

With that dialog, the component of a modal is as short as the one of a page:

```vue
<!-- Pages/Users/Show.vue -->
<script setup>
import ModalDialog from '../../Components/ModalDialog.vue'

defineProps({ user: Object })
</script>

<template>
  <ModalDialog :title="user.name">
    <p>{{ user.email }}</p>
  </ModalDialog>
</template>
```

The rest of the examples use Vue. In React, everything is the same, with imports from `inertia-modal/react`.

### Closing a modal

`leave()` is a visit to the page that the modal was opened from, which loads its new props. When the modal was opened directly, such as from a shared link, it goes to the base URL. You can pass the [visit options](https://inertiajs.com/manual-visits) of Inertia:

```js
leave({ onSuccess: () => console.log('Closed') })
```

Since it takes these options, call it yourself in a callback, such as `onSuccess: () => leave()`, instead of passing `leave`.

A closed modal is also gone from the browser history, so the back button doesn't open it again, unless you [keep it there](#keeping-a-closed-modal-in-the-browser-history).

### Modal props

Modal props support everything that [Inertia props](https://inertiajs.com/responses) do, including dot notation:

```php
return Inertia::modal('Users/Show', [
    'user' => $user,
    'filters.search' => request('search'),
    'stats' => Inertia::defer(fn () => $user->stats()),
    'comments' => Inertia::merge($user->comments()->latest()->get())->matchOn('id'),
])->baseUrl('/users');
```

You can add more with `->with('user', $user)` or `->with(['user' => $user])`.

In `only`, `except` and components such as `<Deferred>`, wrap the names of modal props in `modalData()`:

```js
import { modalData } from 'inertia-modal/vue'

router.reload({ only: [modalData('stats')] })
```

```vue
<Deferred :data="modalData('stats')">
  <template #fallback>Loading…</template>
  <Stats :stats="stats" />
</Deferred>
```

This gives `'_modal.props.stats'`, since the modal is a prop of the page with the name `_modal`. It also takes a list, and without a name, it stands for all props of the modal.

A modal keeps its state when it is reloaded, such as the input of a form.

### Submitting a form

Redirect back to the modal, such as with `back()`, and close it when the form succeeds:

```vue
<script setup>
import { useForm } from '@inertiajs/vue3'
import { modalData, useModal } from 'inertia-modal/vue'

const props = defineProps({ user: Object })

const { close } = useModal()
const form = useForm({ name: props.user.name })

const submit = () => form.put(`/users/${props.user.id}`, {
  only: [modalData()],
  onSuccess: close,
})
</script>
```

The modal stays open when the validation fails.

With `only: [modalData()]`, the response just updates the props of the modal, so it stays mounted and can animate out. Without it, the redirect opens the modal again from scratch. Add the shared props that you need, such as `only: [modalData(), 'notifications']`. Validation errors and data from `Inertia::flash()` are always included.

You can also redirect to the page behind the modal. Leave out `only` then, so that the page gets its new props. This closes the modal at once, but leaves it in the browser history. When the request deletes what the modal shows, see [how to redirect then](#deleting-what-a-modal-shows).

### Opening a modal from another modal

By default, a new modal replaces the one on the screen, and closing it leads to the page beneath both. To return to the previous modal instead, add the `X-Inertia-Modal-Return` header:

```vue
<Link href="/tasks/5" :headers="{ 'X-Inertia-Modal-Return': 'true' }">Open task</Link>
```

```js
router.visit('/tasks/5', { headers: { 'X-Inertia-Modal-Return': 'true' } })
```

You can open any number of modals this way. Each one closes to the modal it was opened from, and the first one to its page. A link to a modal that is already open underneath leads back to it, without the ones above it.

## The page behind a modal

### Staying up to date

When a modal closes, the page behind it gets fresh props, but it isn't mounted again. Values that you copied from the props once stay as they were:

```js
const total = ref(props.users.length) // stays the same after closing a modal
const total = computed(() => props.users.length) // is updated
```

To mount the page again, turn off `preserveState`:

```js
leave({ preserveState: false })
```

Lists with `<InfiniteScroll>` stay complete: the package also loads the other pages of the list again.

### Loading its props while a modal is open

Partial reloads, deferred props and infinite scroll of the page behind keep working while a modal is open:

```js
router.reload({ only: ['users'] })
router.reload({ only: ['users'], data: { search: 'Ann' } })
```

Use `router.reload()` for this, also when the page loads data as it mounts. A visit to the URL of the page, such as `router.get('/users', { search: 'Ann' })`, goes to that page and closes the modal.

To clear a filter, send an empty value, such as `search: ''`, instead of `undefined`. The filter stays out of the address bar, unless the URL of the modal has the same parameter. Closing the modal leads to the page with that filter.

Without `only` or `except`, `router.reload()` and `usePoll()` just reload the modal while it is open. To keep the page behind it polling, name its props: `usePoll(5000, { only: ['users'] })`.

### Its own URL

While a modal is open, `usePage().url` and the address bar have the URL of the modal. `usePageUrl()` gives the page its own URL, such as for the tab that it starts on after a refresh, or for the active item of a menu in the layout:

```js
import { usePageUrl } from 'inertia-modal/vue'

const url = usePageUrl() // a ref with '/users?tab=roles'
const isActive = (href) => url.value.startsWith(href)
```

In React, it's a plain string. Without a modal, it's the same as `usePage().url`.

### Refreshing it when a modal opens

Call `refreshPage()` when opening the modal changes something on the page behind it, such as marking a message as read. The page then loads again once the modal is on the screen:

```php
return Inertia::modal('Messages/Show', ['message' => $message])
    ->baseUrl('/messages')
    ->refreshPage();
```

## Opening a modal directly

When a modal URL is opened directly, such as from a shared link, the modal shows first. The browser then loads the base URL and shows that page behind the modal.

After a refresh, the modal keeps the page that was behind it, and closes to the same page or modal as before.

See [the details](#details-of-direct-opens) for logins, redirects, errors, flash data and titles.

## Using your layout's providers

Modals render after the page, outside its layout, so they don't get what the layout provides, such as the settings of a component library. Move those providers into a component of their own, use it in your layout, and pass it as the `wrapper` of the modals:

```vue
<!-- Components/AppProviders.vue -->
<script setup>
import { ConfigProvider, TooltipProvider } from 'reka-ui'
</script>

<template>
  <ConfigProvider dir="rtl" locale="he">
    <TooltipProvider>
      <slot />
    </TooltipProvider>
  </ConfigProvider>
</template>
```

```js
app.use(modal, { wrapper: AppProviders })
```

In React, the component gets the modals as `children`:

```jsx
// Components/AppProviders.jsx
import { Direction, Tooltip } from 'radix-ui'

export default function AppProviders({ children }) {
  return (
    <Direction.Provider dir="rtl">
      <Tooltip.Provider>{children}</Tooltip.Provider>
    </Direction.Provider>
  )
}
```

```jsx
setupModal(app, { wrapper: AppProviders })
```

Providers around Inertia's `App` itself reach modals without a wrapper. Don't put a toaster in the wrapper as well, or every message shows twice.

If you use a `<Teleport>` or a portal, its target has to be outside the layout, such as `body`. The layout isn't there yet when a modal is opened directly.

## Testing your modals

`assertModal()` asserts that a response shows a modal. You can pass the component and the base URL that you expect:

```php
$this->get(route('users.show', $user))->assertModal();
$this->get(route('users.show', $user))->assertModal('Users/Show', '/users');
```

`assertModalProps()` asserts its props, with Laravel's [fluent JSON assertions](https://laravel.com/docs/http-tests#fluent-json-testing). It doesn't fail for props that you don't mention:

```php
use Illuminate\Testing\Fluent\AssertableJson;

$this->get(route('users.show', $user))
    ->assertModalProps(fn (AssertableJson $props) => $props
        ->where('user.id', $user->id)
        ->has('comments', 3)
        ->missing('stats')); // a deferred prop
```

To test the page behind a modal, request its own URL.

## Advanced

### Always closing to the base URL

Call `forceBase()` to close a modal to its base URL, no matter where it was opened from:

```php
return Inertia::modal('Users/Show', ['user' => $user])
    ->baseUrl('/users')
    ->forceBase();
```

Add `refreshPage()` to also show the base page behind the modal while it is open.

Both methods accept a boolean, such as `->forceBase($user->isGuest())`.

### Deleting what a modal shows

When a request deletes what the modal shows, there is no modal to go back to. Redirect to the URL that the modal closes to instead, which the browser sends with every request other than `GET`:

```php
return redirect($request->header('X-Inertia-Modal-Redirect', '/users'));
```

```js
router.delete(`/users/${props.user.id}`, { replace: true }) // takes the modal out of the browser history
```

### Keeping a closed modal in the browser history

Pass `replace: false`, and the back button opens the modal again:

```js
leave({ replace: false })
```

Older browsers without the [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) always keep it.

### Loading props of the modal and the page

A visit can name props of both, which then load in separate requests. Its callbacks, such as `onSuccess`, belong to the request of the modal, so the props of the page may arrive later:

```js
router.reload({ only: [modalData('stats'), 'users'] }) // side by side
form.put(url, { only: [modalData(), 'users'] }) // the users load after the form succeeds
```

To load everything but the modal, use `router.reload({ except: ['_modal'] })`.

Props of the page load from its own URL, through its own route and middleware.

### Mounting the page again in other visits

Only `leave()` accepts `preserveState: false`. In a link or another visit that opens or closes a modal, a plain `false` is the same as not passing the option, so pass a callback instead:

```vue
<Link href="/users/1" :preserve-state="() => false">Open user</Link>
```

### Details of direct opens

- **The base URL can be another modal.** The modal then opens over the page behind that one, and closes to the other modal first.
- **When the base URL redirects**, the page that it leads to shows behind the modal.
- **When the base URL fails**, such as for a user who may not see that page, the browser goes there, so the user sees your error page.
- **Flash data** from `Inertia::flash()` arrives together with the page, so that your layout can show it.
- **After logging in**, have the browser load the intended URL in full, with `return Inertia::location(redirect()->intended('/dashboard'))`. Otherwise a modal opens over the login page.
- **When both set a title** with `<Head>`, the browser shows the one of the page. With Inertia's `serverHead` option, it stays the one of the modal.

### Server-side rendering

With [server-side rendering](https://inertiajs.com/server-side-rendering), the server renders a modal that is opened directly, and the browser adds the page behind it. The server leaves out a modal in a Vue `<Teleport>`, and all modals when you pass a `resolve` callback for them. These show once the browser takes over, and so does a native `<dialog>`.

### Shared props

Responses of modals include your shared props. Share expensive ones that rarely change with Inertia's `shareOnce()`, so that the browser keeps them instead of loading them with every modal and page:

```php
Inertia::shareOnce('countries', fn () => Country::all());
```

### Reserved names

Don't name a page prop or a shared prop `_modal`. Don't name a modal prop `key` either, or `ref` in Vue, since these don't arrive in the component.

### Loading modals in another way

Modals load like the pages of your app. If yours are somewhere else, pass a `resolve` callback:

```js
app.use(modal, { resolve: (name) => ... }) // Vue
setupModal(app, { resolve: (name) => ... }) // React
```

The `resolve` callback of `createInertiaApp()` has to find them as well, since a modal that is [opened directly](#opening-a-modal-directly) is the first page that Inertia loads. So does your root template, if it loads the component of the page with `@vite`, as in Laravel's starter kits.

## Example app

[`workbench`](workbench) has a small task tracker, in Vue and in React, which uses most of the features above. Clone this repository and start it at `http://localhost:8000`:

```bash
composer install
composer serve
```

Switch between Vue and React at the top of the page. Starting the app also resets its sample data.

## Contributing

```bash
composer install
npm ci

composer test
npm test
```

The example app has tests of its own, which run in Google Chrome, in Vue and in React:

```bash
npm --prefix workbench ci
npm --prefix workbench test
```

Run `npm run build` after changing the frontend code, since `dist` is a part of the package and the example app uses it. While you edit the frontend of the example app, run `npm --prefix workbench run dev` next to it.

## Changelog

See the [changelog](CHANGELOG.md) for what changed in each version.

## Security vulnerabilities

Please review [our security policy](.github/SECURITY.md) on how to report security vulnerabilities.

## Credits

- [emargareten](https://github.com/emargareten)
- [All Contributors](../../contributors)

## License

The MIT License (MIT). Please see the [license file](LICENSE.md) for more information.
