# Inertia Modal

[![Latest Version on Packagist](https://img.shields.io/packagist/v/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)
[![GitHub Tests Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/run-tests.yml?branch=master&label=tests&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3Arun-tests+branch%3Amaster)
[![GitHub Code Style Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/fix-php-code-style-issues.yml?branch=master&label=code%20style&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3A"Fix+PHP+code+style+issues"+branch%3Amaster)
[![Total Downloads](https://img.shields.io/packagist/dt/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)

Modals for Laravel and Inertia that work like pages. Each one has its own route, controller and URL, and opens on top of the page that the user is on. For Vue and React.

Return `Inertia::modal()` from a controller:

```php
return Inertia::modal('Users/Show', ['user' => $user])->baseUrl('/users');
```

And link to it like to any other page:

```vue
<Link href="/users/1">Ann</Link>
```

## Why Inertia Modal?

- Every modal has a URL that you can share, refresh and open in a new tab
- The page behind it keeps its scroll position and state
- That page gets fresh data when the modal closes
- Forms, partial reloads, deferred props, polling and infinite scroll work as usual
- Modals can open other modals, and return to them
- The back button doesn't bring back a closed modal
- You can use any dialog, from shadcn, Headless UI or your own markup
- It adds only about 12 KB of JavaScript (gzipped)
- TypeScript types and test helpers are included

See it all at work in the [example app](#example-app).

## Installation

You need PHP 8.2 or newer, Laravel 12 or 13, and Inertia v3 with Vue 3 or React 19. React needs `@inertiajs/react` 3.12 or newer. Upgrading from an older version? Follow the [upgrade guide](UPGRADE.md).

**1. Install the package.** This includes the frontend code:

```bash
composer require emargareten/inertia-modal
```

**2. Add an alias** to `vite.config.js`:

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

With TypeScript, add it to the `paths` in `tsconfig.json` as well:

```json
"inertia-modal/*": ["./vendor/emargareten/inertia-modal/*"]
```

**3. Set it up** where you call `createInertiaApp()`. If you have a separate file for server-side rendering, such as `ssr.js` or `ssr.tsx`, do the same there.

In Vue:

```js
import { modal } from 'inertia-modal/vue'

createInertiaApp({
  // ...
  withApp(app) {
    app.use(modal)
  },
})
```

In React:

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

Inertia ignores `withApp` then, so use that callback instead. In Vue:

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

## Creating a modal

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

Every modal needs a base URL. It's the page to show behind the modal when someone opens the modal's URL directly, such as from a shared link. You can also use `baseRoute('users.index')` or `baseAction([UserController::class, 'index'])`.

### The component

Put the component next to your pages, and show its content in a dialog. In Vue, with [shadcn-vue](https://www.shadcn-vue.com/docs/components/dialog):

```vue
<script setup>
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useModal } from 'inertia-modal/vue'

defineProps({ user: Object })

const { show, close } = useModal()
</script>

<template>
  <Dialog :open="show" @update:open="close">
    <DialogContent>
      <DialogTitle>{{ user.name }}</DialogTitle>
      <p>{{ user.email }}</p>
    </DialogContent>
  </Dialog>
</template>
```

In React, with [shadcn](https://ui.shadcn.com/docs/components/dialog):

```jsx
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useModal } from 'inertia-modal/react'

export default function Show({ user }) {
  const { show, close } = useModal()

  return (
    <Dialog open={show} onOpenChange={close}>
      <DialogContent>
        <DialogTitle>{user.name}</DialogTitle>
        <p>{user.email}</p>
      </DialogContent>
    </Dialog>
  )
}
```

Any other dialog works too, with what `useModal()` gives you:

- `show`: whether the modal should be visible
- `close()`: closes the modal, and goes back to the page behind it
- `leave()`: does the same without an animation
- `props`: the props of the modal

In Vue, `show` and `props` are refs. The other examples are in Vue, but everything works the same in React, with imports from `inertia-modal/react`.

### The link

Link to the modal like to any page. You don't need `preserve-scroll` or `preserve-state` for that:

```vue
<Link href="/users/1">Ann</Link>
```

## Using modals

### Closing a modal

`close()` hides the modal and loads fresh props for the page behind it. For a "Cancel" button, where nothing changed, you can skip loading them:

```js
close({ refresh: false })
```

### Submitting a form

Redirect back to the modal in your controller, such as with `back()`, and close the modal when the form succeeds:

```js
import { useForm } from '@inertiajs/vue3'
import { modalData, useModal } from 'inertia-modal/vue'

const { close } = useModal()
const form = useForm({ name: '' })

const submit = () => form.post('/users', {
  only: [modalData()],
  onSuccess: close,
})
```

With `only: [modalData()]`, the same modal stays on the screen until it closes. Without it, the redirect opens the modal again from scratch. If you need shared props as well, name them too: `only: [modalData(), 'notifications']`.

When validation fails, the modal stays open and the form gets the errors. Data from `Inertia::flash()` always arrives as well.

If the form redirects to a page instead of the modal, such as the new record, add `replace: true`. Otherwise, the back button opens the modal again.

### Deleting what the modal shows

After deleting it, there is no modal to go back to, so close it from the server:

```php
use Emargareten\InertiaModal\Modal;

public function destroy(User $user)
{
    $user->delete();

    return Modal::close();
}
```

This works for any request other than `GET`. Without an open modal, it redirects back, or to the URL that you pass: `Modal::close('/users')`.

### Modal props

Modal props can do everything that [Inertia props](https://inertiajs.com/responses) can, and you can add more with `->with()`:

```php
return Inertia::modal('Users/Show', [
    'user' => $user,
    'stats' => Inertia::defer(fn () => $user->stats()),
])->baseUrl('/users');
```

In `only`, `except` and components such as `<Deferred>`, wrap the names of modal props in `modalData()`:

```vue
<Deferred :data="modalData('stats')">
  <template #fallback>Loading…</template>
  <Stats :stats="stats" />
</Deferred>
```

```js
router.reload({ only: [modalData('stats')] })
```

A modal keeps its state when it reloads, such as the input of a form.

### Opening a modal from another modal

A new modal replaces the one on the screen. To return to the previous modal when the new one closes, add this header:

```vue
<Link href="/tasks/5" :headers="{ 'X-Inertia-Modal-Return': 'true' }">Open task</Link>
```

### Opening a modal after logging in

When someone who isn't logged in opens the URL of a modal, have your login redirect show it over its base page:

```php
return redirect()->intended('/dashboard')->withBasePage();
```

Without `withBasePage()`, it opens over the login page.

## The page behind a modal

### Keeping it up to date

The page gets fresh props when a modal closes, but it isn't mounted again. Use computed values instead of copies:

```js
const total = ref(props.users.length) // stays the same
const total = computed(() => props.users.length) // is updated
```

A list with `<InfiniteScroll>` keeps all the pages that the user has loaded.

### Reloading its props

`router.reload()` works while a modal is open. Name the props of the page, or it reloads the modal:

```js
router.reload({ only: ['users'] })
router.reload({ only: ['users'], data: { search: 'Ann' } })
usePoll(5000, { only: ['users'] })
```

### Getting its URL

`usePage().url` is the URL of the modal while one is open. Use `usePageUrl()` for the URL of the page itself, such as for the active item of a menu:

```js
import { usePageUrl } from 'inertia-modal/vue'

const url = usePageUrl() // '/users?tab=roles', as a ref in Vue
```

### Loading it again when a modal opens

Use `refreshPage()` when opening the modal changes something on the page, such as marking a message as read:

```php
return Inertia::modal('Messages/Show', ['message' => $message])
    ->baseUrl('/messages')
    ->refreshPage();
```

## Using your layout's providers

Modals render outside your layout. If they need something that the layout provides, such as the settings of a component library, move those providers into a component of their own:

```vue
<!-- Components/Providers.vue -->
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

Use it in your layout, and pass it as the `wrapper` of the modals. In React, it gets them as `children`:

```js
app.use(modal, { wrapper: Providers }) // Vue
setupModal(app, { wrapper: Providers }) // React
```

Don't put a toaster in the wrapper, or every message shows twice. Providers around Inertia's `App` itself reach modals without a wrapper.

A `<Teleport>` or portal in a modal needs a target outside the layout as well, such as `body`.

## Testing

```php
use Illuminate\Testing\Fluent\AssertableJson;

$this->get('/users/1')
    ->assertModal('Users/Show', '/users') // the component and the base URL are optional
    ->assertModalProps(fn (AssertableJson $props) => $props
        ->where('user.id', 1)
        ->missing('stats')); // a deferred prop
```

The props use Laravel's [fluent JSON assertions](https://laravel.com/docs/http-tests#fluent-json-testing), but don't fail for props that you don't mention. To test the page behind a modal, request its own URL.

## Advanced

<details>
<summary>Opening a modal without a request</summary>

A modal that needs nothing from the server, such as a create form, can open right away:

```js
import { openModal } from 'inertia-modal/vue' // or 'inertia-modal/react'

openModal('/users/create', 'Users/Create')
openModal('/users/create', 'Users/Create', { props: { role: 'editor' } })
openModal(UserController.create(), 'Users/Create') // with Laravel Wayfinder
```

It still needs its normal route with the same props, for when the user refreshes the page.

</details>

<details>
<summary>Always showing the base page</summary>

With `base: true`, the base page shows behind the modal, no matter where it was opened from. The modal then also closes to that page:

```php
return Inertia::modal('Users/Show', ['user' => $user])
    ->baseUrl('/users')
    ->refreshPage(base: true);
```

To only do this sometimes, pass a condition first: `->refreshPage($user->isGuest(), base: true)`.

</details>

<details>
<summary>Visit options for closing a modal</summary>

`close()` and `leave()` make a visit to the page behind the modal, and take the [visit options](https://inertiajs.com/manual-visits) of Inertia:

```js
close({ visitOptions: { onSuccess: () => console.log('Closed') } })
leave({ onSuccess: () => console.log('Closed') })
```

You can pass `close` as a callback, such as `onSuccess: close`. Call `leave` yourself instead: `onSuccess: () => leave()`.

With `close({ refresh: false })`, the shared props stay the ones that came with the modal. Leave it out when they differ by page, such as breadcrumbs.

</details>

<details>
<summary>Keeping a closed modal in the browser history</summary>

Pass `replace: false`, and the back button opens the modal again:

```js
close({ visitOptions: { replace: false } })
```

Older browsers without the [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) always keep it.

</details>

<details>
<summary>Mounting the page behind a modal again</summary>

That page keeps its state. To have it start from scratch, turn off `preserveState`:

```js
close({ visitOptions: { preserveState: false } })
```

In a link or another visit that opens or closes a modal, pass a callback instead. A plain `false` does nothing there:

```vue
<Link href="/users/1" :preserve-state="() => false">Open user</Link>
```

</details>

<details>
<summary>Opening many modals from each other</summary>

With the `X-Inertia-Modal-Return` header, each modal closes to the one it was opened from, and the first one to its page. A link to a modal that is already open underneath leads back to it, without the ones above it.

</details>

<details>
<summary>Filtering the page behind a modal</summary>

Use `router.reload()` for this, also when the page loads data as it mounts. A visit to the URL of the page, such as `router.get('/users', { search: 'Ann' })`, goes to that page and closes the modal.

The filter stays out of the address bar, unless the URL of the modal has the same parameter. Closing the modal leads to the page with that filter. To clear it, send an empty value, such as `search: ''`, instead of `undefined`.

</details>

<details>
<summary>Loading props of the modal and the page together</summary>

A visit can name props of both, which then load in separate requests. Its callbacks, such as `onSuccess`, belong to the request of the modal, so the props of the page may arrive later:

```js
router.reload({ only: [modalData('stats'), 'users'] }) // side by side
form.put(url, { only: [modalData(), 'users'] }) // the users load after the form succeeds
```

To load everything but the modal, use `router.reload({ except: ['_modal'] })`.

Props of the page load from its own URL, through its own route and middleware.

</details>

<details>
<summary>What happens when a modal is opened directly</summary>

The modal shows first. The browser then loads the base URL, and shows that page behind the modal. After a refresh, the modal keeps the page that was behind it, and closes to the same page or modal as before.

- **The base URL can be another modal.** The modal then opens over the page behind that one, and closes to the other modal first.
- **When the base URL redirects**, the page that it leads to shows behind the modal.
- **When the base URL fails**, such as for a user who may not see that page, the browser goes there, so the user sees your error page.
- **Flash data** from `Inertia::flash()` arrives together with the page, so that your layout can show it.
- **When both set a title** with `<Head>`, the browser shows the one of the page. With Inertia's `serverHead` option, it stays the one of the modal.

</details>

<details>
<summary>Redirecting after a login</summary>

`withBasePage()` does nothing when the redirect leads to a page without a modal. It doesn't work for a URL with a fragment, such as `/users/1#roles`.

If the intended URL may not be an Inertia page, such as a download, load it in full instead:

```php
return Inertia::location(redirect()->intended('/dashboard'));
```

</details>

<details>
<summary>Server-side rendering</summary>

With [server-side rendering](https://inertiajs.com/server-side-rendering), the server renders a modal that is opened directly, and the browser adds the page behind it. These only show once the browser takes over:

- a modal in a Vue `<Teleport>`
- a native `<dialog>`
- all modals, when you pass a `resolve` callback for them

</details>

<details>
<summary>Names and shared props</summary>

The modal is a prop of the page with the name `_modal`, so `modalData('stats')` gives `'_modal.props.stats'`. It also takes a list of names. Without a name, it stands for all props of the modal.

- Don't name a page prop or a shared prop `_modal`.
- Don't name a modal prop `key`, or `ref` in Vue. These don't arrive in the component.

Responses of modals include your shared props. Share expensive ones that rarely change with Inertia's `shareOnce()`, so that the browser keeps them:

```php
Inertia::shareOnce('countries', fn () => Country::all());
```

</details>

<details>
<summary>Modals in another folder</summary>

Modals load like the pages of your app. If yours are somewhere else, pass a `resolve` callback:

```js
app.use(modal, { resolve: (name) => ... }) // Vue
setupModal(app, { resolve: (name) => ... }) // React
```

The `resolve` callback of `createInertiaApp()` has to find them as well, since a modal that is opened directly is the first page that Inertia loads. So does your root template, if it loads the component of the page with `@vite`, as in Laravel's starter kits.

</details>

## Example app

[`workbench`](workbench) has a small task tracker, in Vue and in React. Clone this repository and start it at `http://localhost:8000`:

```bash
composer install
composer serve
```

Switch between Vue and React at the top of the page. Starting the app also resets its sample data.

## Contributing

```bash
composer install
npm ci
npm --prefix workbench ci

composer test
npm test
npm --prefix workbench test # the example app, in Google Chrome
```

Run `npm run build` after changing the frontend code, since `dist` is a part of the package. While you edit the frontend of the example app, run `npm --prefix workbench run dev` next to it.

See the [changelog](CHANGELOG.md) for what changed in each version, and the [security policy](.github/SECURITY.md) for how to report a vulnerability.

## Credits

- [emargareten](https://github.com/emargareten)
- [All Contributors](../../contributors)

## License

The MIT License (MIT). Please see the [license file](LICENSE.md) for more information.
