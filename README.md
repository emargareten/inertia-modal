# Inertia Modal

[![Latest Version on Packagist](https://img.shields.io/packagist/v/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)
[![GitHub Tests Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/run-tests.yml?branch=master&label=tests&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3Arun-tests+branch%3Amaster)
[![GitHub Code Style Action Status](https://img.shields.io/github/actions/workflow/status/emargareten/inertia-modal/fix-php-code-style-issues.yml?branch=master&label=code%20style&style=flat-square)](https://github.com/emargareten/inertia-modal/actions?query=workflow%3A"Fix+PHP+code+style+issues"+branch%3Amaster)
[![Total Downloads](https://img.shields.io/packagist/dt/emargareten/inertia-modal.svg?style=flat-square)](https://packagist.org/packages/emargareten/inertia-modal)

Inertia Modal is a Laravel package that lets you implement backend-driven modal dialogs for Inertia apps. A modal feels like a part of the page it opens over, while it has its own route and URL: you can link to it, share it and open it directly.

> [!NOTE]
> This package supports Laravel 12+, PHP 8.2+ and Inertia v3, with Vue 3 or React 19. React needs Inertia 3.12 or newer. Import from `inertia-modal/vue` or `inertia-modal/react`. The examples use Vue; see [React](#react) for what differs.

Upgrading from v3? Version 4 changes how modals open and close, so please read the [breaking changes](CHANGELOG.md) first.

## Installation

Install the package with Composer, which includes the frontend code:

```bash
composer require emargareten/inertia-modal
```

Install the frontend peer dependencies in your application if they are not already present:

```bash
npm install @inertiajs/vue3 vue
```

Or, for React:

```bash
npm install @inertiajs/react react react-dom
```

Optionally, add an alias for the frontend code. The examples below use it. Without the alias, import from `vendor/emargareten/inertia-modal/vue` or `vendor/emargareten/inertia-modal/react` instead.

```javascript
// vite.config.js
import { defineConfig } from 'vite'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      'inertia-modal': path.resolve('vendor/emargareten/inertia-modal'),
    },
  },
})
```

If you use TypeScript, add the alias to your `tsconfig.json` as well:

```json
{
  "compilerOptions": {
    "paths": {
      "inertia-modal/*": ["./vendor/emargareten/inertia-modal/*"]
    }
  }
}
```

### Vue

Add the `modal` plugin to your app:

```javascript
import { createInertiaApp } from '@inertiajs/vue3'
import { createApp, h } from 'vue'
import { modal } from 'inertia-modal/vue'
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers'

createInertiaApp({
  resolve: (name) => resolvePageComponent(`./Pages/${name}.vue`, import.meta.glob('./Pages/**/*.vue')),
  setup({ el, App, props, plugin }) {
    createApp({ render: () => h(App, props) })
      .use(plugin)
      .use(modal)
      .mount(el)
  },
})
```

If your app has no `setup` callback, use `withApp` instead:

```javascript
createInertiaApp({
  // ...
  withApp(app) {
    app.use(modal)
  },
})
```

Modals load like the pages of your app. To load them in another way, pass a `resolve` callback, such as `app.use(modal, { resolve: (name) => ... })`.

If you use server-side rendering, add the plugin in `ssr.js` as well. Without it, the HTML of the server doesn't match what the browser renders, so Vue renders the whole page again.

### React

Pass the element of Inertia's `App` through `setupModal()`:

```jsx
import { createInertiaApp } from '@inertiajs/react'
import { createRoot } from 'react-dom/client'
import { setupModal } from 'inertia-modal/react'
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers'

createInertiaApp({
  resolve: (name) => resolvePageComponent(`./Pages/${name}.jsx`, import.meta.glob('./Pages/**/*.jsx')),
  setup({ el, App, props }) {
    createRoot(el).render(setupModal(<App {...props} />))
  },
})
```

If your app has no `setup` callback, use `withApp` instead. When it renders more, pass only `app`:

```jsx
createInertiaApp({
  // ...
  withApp(app) {
    return <TooltipProvider>{setupModal(app)}</TooltipProvider>
  },
})
```

If you use server-side rendering, do the same in `ssr.jsx`, so that the server and the browser render the same.

As with Vue, `setupModal()` also accepts a `resolve` callback, to load modals in another way than pages, such as `setupModal(<App {...props} />, { resolve: (name) => ... })`.

`useModal()` returns `show` and `props` as plain values instead of refs:

```jsx
import { Dialog, DialogPanel, Transition } from '@headlessui/react'
import { useModal } from 'inertia-modal/react'

export default function ModalDialog({ children }) {
  const { show, close, redirect } = useModal()

  return (
    <Transition appear show={show} afterLeave={() => redirect()}>
      <Dialog className="relative z-10" onClose={close}>
        <DialogPanel className="mx-auto max-w-lg rounded-2xl bg-white p-6">{children}</DialogPanel>
      </Dialog>
    </Transition>
  )
}
```

### Providers from your layout

Modals render after the page, outside its layout. So they don't get what the layout provides, such as the settings of a component library. Move those providers into a component of their own, use that in the layout, and pass it as the `wrapper` of the modals.

In Vue, the component has a default slot:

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

```javascript
app.use(modal, { wrapper: Providers })
```

In React, it gets the modals as `children`:

```jsx
import { Direction, Tooltip } from 'radix-ui'

export default function Providers({ children }) {
  return (
    <Direction.Provider dir="rtl">
      <Tooltip.Provider>{children}</Tooltip.Provider>
    </Direction.Provider>
  )
}
```

```jsx
setupModal(<App {...props} />, { wrapper: Providers })
```

The wrapper renders around a modal for as long as that is mounted. A modal stays mounted until it calls `redirect()`, also when the user goes to another page, so that it can animate out there as well. Keep a toaster in the layout, since a second one in the wrapper shows every message twice. Providers that you put around Inertia's `App` itself reach modals without a wrapper.

Elements of the layout are not there yet when a modal is [opened directly](#opening-a-modal-directly). So give a `<Teleport>` in Vue, or a portal in React, a target outside the layout, such as `body` or an element in your root template.

## Usage

### Rendering a modal

Modals have their own routes:

```php
// the page behind the modal
Route::get('users', [UserController::class, 'index'])->name('users.index');

// the modal
Route::get('users/{user}', [UserController::class, 'show'])->name('users.show');
```

Render the modal from a controller, with the route of the page to show behind it when its URL is opened directly:

```php
use Emargareten\InertiaModal\Modal;
use Inertia\Inertia;

class UserController extends Controller
{
    public function show(User $user): Modal
    {
        return Inertia::modal('Users/Show', ['user' => $user])->baseRoute('users.index');
    }
}
```

You can also set this page with `baseAction([UserController::class, 'index'])` or `baseURL('/users')`.

Link to the modal like to any other page:

```vue
<Link :href="`/users/${user.id}`">Show user</Link>
```

### Building the modal component

The package is **headless**: you have full control over the look of your modals, whether it's a dialog or a slide-over panel. Use the `useModal()` composable to connect any component to it:

- `show`: whether the modal should be visible
- `close()`: hide the modal, so that it can animate out
- `redirect(options)`: leave the modal and go back to the page it was opened from
- `props`: the props of the modal

This example uses [Headless UI](https://headlessui.com/v1/vue/dialog):

```vue
<template>
  <TransitionRoot appear as="template" :show="show">
    <Dialog as="div" class="relative z-10" @close="close">
      <TransitionChild @after-leave="redirect" as="template">
        <div class="fixed inset-0 bg-black/75 transition-opacity" />
      </TransitionChild>

      <div class="fixed inset-0 overflow-y-auto">
        <div class="flex min-h-full items-center justify-center p-4 text-center">
          <TransitionChild as="template">
            <DialogPanel class="w-full max-w-lg transform overflow-hidden rounded-2xl bg-white p-6 text-left align-middle shadow-xl transition-all">
              <DialogTitle as="h3" class="text-lg font-medium leading-6 text-gray-900">
                <slot name="title" />
              </DialogTitle>
              <slot />
            </DialogPanel>
          </TransitionChild>
        </div>
      </div>
    </Dialog>
  </TransitionRoot>
</template>

<script setup>
import { TransitionRoot, TransitionChild, Dialog, DialogPanel, DialogTitle } from '@headlessui/vue'
import { useModal } from 'inertia-modal/vue'

const { show, close, redirect } = useModal()
</script>
```

### Closing a modal

`redirect()` visits the page the modal was opened from, or the base URL when the modal was opened directly. When the modal closes to the page behind it, and props of that page were loaded with other data while the modal was open, such as a filter, it visits the page with that data. It accepts all [visit options](https://inertiajs.com/manual-visits) of Inertia:

```javascript
redirect({ onSuccess: () => console.log('Closed') })
```

When the visit is cancelled, such as by an `onBefore` callback that returns `false`, the modal stays open. It opens again when the visit fails.

This also drops the modal from the browser history, so the back button goes to the page before instead of opening the modal again. Pass `replace: false` to keep the modal in the history.

> [!NOTE]
> This relies on the browser's [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API). In browsers without it, the modal stays in the history.

### Submitting a form

To close a modal after submitting its form, redirect back to the modal and close it from there:

```php
public function update(Request $request, User $user): RedirectResponse
{
    $user->update($request->validate(['name' => 'required']));

    return back();
}
```

```vue
<script setup>
import { useForm } from '@inertiajs/vue3'
import { useModal } from 'inertia-modal/vue'

const props = defineProps({ user: Object })

const { close } = useModal()
const form = useForm({ name: props.user.name })

const submit = () => form.put(`/users/${props.user.id}`, { onSuccess: close })
</script>
```

The modal stays open when the validation fails. A redirect to the page behind the modal closes it as well, but leaves the modal in the history, so the back button opens it again.

A modal is mounted again when its form redirects back to it, so it disappears without animating out. To keep it mounted, only load its props:

```javascript
form.put(`/users/${props.user.id}`, { only: ['_modal.props'], onSuccess: close }) // all props of the modal
```

This leaves out your shared props, so add the ones that the response needs, such as your own flash messages. Data from `Inertia::flash()` and validation errors are always included.

### The page behind the modal

The page on the screen stays as it is when a modal opens over it, including its data, scroll position and state. There is no need for `preserve-scroll` or `preserve-state`.

The same goes for closing the modal, except that the page receives fresh props. Everything that reads from the props is up to date, but values that were copied from the props once are not, since the page is not mounted again:

```javascript
const total = ref(props.users.length) // stays the same after closing a modal
const total = computed(() => props.users.length) // is updated
```

To mount the page again, pass a function, since a plain `false` is the same as Inertia's default. `preserveScroll` works the same way:

```javascript
redirect({ preserveState: () => false })
```

The page is always reset when the modal closes to another page.

A list with `<InfiniteScroll>` also stays as it is. The response only has one page of the list, so the package loads the others again in the background and then shows the fresh list at once.

While the modal is open, deferred props, infinite scroll and partial reloads of the page behind it keep working:

```javascript
router.reload({ only: ['users'] })
router.reload({ only: ['users'], data: { search: 'Ann' } })
router.reload({ except: ['_modal'] })
```

These props load from the URL of that page, through its own route and middleware. The address bar keeps the URL of the modal, also with a filter, unless that URL has the same parameter. The modal then closes to the filtered page. To clear a filter, send an empty value, such as `data: { search: '' }`. With `undefined` the filter stays, since the URL of the modal doesn't have it.

`router.reload()` without names only reloads the modal. When a visit names props of both, the modal and the page load in separate requests:

```javascript
router.reload({ only: [modalData('stats'), 'users'] }) // side by side
form.put(url, { only: [modalData('user'), 'users'] }) // the users load after the form succeeds
```

The callbacks of the visit belong to the request of the modal, so `onSuccess` may run before the props of the page are there.

#### Refreshing the page

Call `refreshBackdrop()` to load the page behind the modal again when the modal opens:

```php
return Inertia::modal('Users/Show', ['user' => $user])
    ->baseRoute('users.index')
    ->refreshBackdrop();
```

The modal shows first. The browser then loads the page in a request of its own, and the page keeps its scroll position and state. Reloading the modal, such as with `router.reload()` or polling, doesn't load the page again.

#### Always closing to the base URL

Call `forceBase()` to close the modal to its base URL, no matter where it was opened from:

```php
return Inertia::modal('Users/Show', ['user' => $user])
    ->baseRoute('users.index')
    ->forceBase();
```

Together with `refreshBackdrop()`, the page of the base URL also takes the place of the page behind the modal, while the modal stays open.

Both methods accept a boolean.

#### Opening a modal directly

When a modal URL is opened directly, such as from a shared link or by a refresh, the modal shows first. The browser then loads its base URL, like any other page of your app, and shows that page behind the modal.

After a refresh, the modal keeps the page that was behind it instead, also with a filter, and closes to the same page or modal as before. So does a modal that loads in full because a deploy changed your assets.

The base URL can be another modal. The modal then opens over the page behind that other modal, and closes to the other modal first.

When the base URL redirects, the page it leads to shows behind the modal. When it fails, such as for a user who may not see that page, or isn't an Inertia page, the browser leaves the modal and goes to the base URL.

Data from `Inertia::flash()` arrives together with the page, so that your layout can show it.

> [!NOTE]
> The component of the modal is the page of the first response. The `resolve` callback of `createInertiaApp()` therefore has to find your modals too, also when you load them with a `resolve` callback of their own. So does a root template that loads the component of the page with `@vite`, as in Laravel's starter kits.

With [server-side rendering](https://inertiajs.com/server-side-rendering), the server renders the modal, unless it has a `resolve` callback of its own, and the browser adds the page behind it. In Vue, a modal in a `<Teleport>` only renders in the browser, since Inertia leaves the content of teleports out of the HTML.

When both the modal and the page set a title with `<Head>`, the browser shows the one of the page, since that arrives last. With Inertia's `serverHead` option, the title and meta tags stay the ones of the modal's response.

### Opening a modal from another modal

When a modal links to another modal, the new one replaces it, and closing the new modal goes to the page beneath both of them. To return to the previous modal instead, add the `X-Inertia-Modal-Return` header to the link or visit:

```vue
<Link href="/tasks/5" :headers="{ 'X-Inertia-Modal-Return': 'true' }">Open task</Link>
```

```javascript
router.visit('/tasks/5', { headers: { 'X-Inertia-Modal-Return': 'true' } })
```

Up to 20 modals can be stacked this way. Each of them closes to the one it was opened from, and the first one to its page. When a link or form leads to a modal further down the stack, the modals above it are left out.

The header has no effect when no modal is open, or when the new modal uses `forceBase()`.

### Modal props

Modal props support everything that [Inertia props](https://inertiajs.com/responses) do, including dot notation:

```php
return Inertia::modal('Users/Show', [
    'user' => $user,
    'filters.search' => request('search'),
    'stats' => Inertia::defer(fn () => $user->stats()),
    'comments' => Inertia::merge($user->comments()->latest()->get())->matchOn('id'),
    'actions' => Inertia::once(fn () => ActionResource::collection($actions)),
])->baseRoute('users.index');
```

Do not name a prop `key` or `ref`, since Vue does not pass these on to components.

You can also add props with `with()`:

```php
return Inertia::modal('Users/Show')
    ->with('user', $user)
    ->with(['filters' => $filters])
    ->baseRoute('users.index');
```

The modal is a prop of the page behind it, named `_modal`, so don't use that name for a page or shared prop. Inertia names the props of the modal `_modal.props.*`, for example in partial reloads. `modalData()` is a shortcut that returns that name, so `modalData('stats')` is the same as writing `'_modal.props.stats'`:

```javascript
import { modalData } from 'inertia-modal/vue'

router.reload({ only: [modalData('stats')] }) // only: ['_modal.props.stats']
form.put(url, { only: [modalData('user'), 'flash'] })
```

The same goes for the `data` of Inertia's components, which also accepts a list of props:

```vue
<Deferred :data="modalData(['stats', 'history'])">
  <template #fallback>Loading…</template>
  <Stats :stats="stats" :history="history" />
</Deferred>
```

A modal keeps its state when it is reloaded, such as the input of a form.

### Shared props

Responses of modals include your shared props. Share expensive ones with Inertia's `shareOnce()`, so that no modal or page loads them again while the browser has them:

```php
Inertia::shareOnce('countries', fn () => Country::all());
```

### Testing modals

`assertModal()` asserts that a response shows a modal, and optionally which component:

```php
$this->get(route('users.show', $user))
    ->assertModal('Users/Show');
```

To check the base URL as well, pass the URL given to `baseRoute()`, `baseAction()` or `baseURL()` as the second argument, or just its path. The request has to open the modal URL directly, as below: the response to a modal opened from a page, with the `X-Inertia` header, doesn't include the base URL.

```php
$this->get(route('users.show', $user))
    ->assertModal('Users/Show', route('users.index'));
```

`assertModalProps()` asserts the props of the modal, with Laravel's [fluent JSON assertions](https://laravel.com/docs/http-tests#fluent-json-testing). Like Inertia's `assertInertia()`, it doesn't fail for props that you don't mention:

```php
use Illuminate\Testing\Fluent\AssertableJson;

$this->get(route('users.show', $user))
    ->assertModal('Users/Show')
    ->assertModalProps(fn (AssertableJson $props) => $props
        ->where('user.id', $user->id)
        ->has('comments', 3)
        ->missing('stats'));
```

Both work for a modal URL that is opened directly and for a modal opened from a page.

## Example app

[`workbench`](workbench) has a small task tracker in Vue and in React, which uses most of the features above: modals that open from other modals, a panel next to a list that keeps loading, forms, deferred props and redirects to a modal. To run it, clone this repository and start it at `http://localhost:8000`:

```bash
composer install
composer serve
```

Switch between Vue and React at the top of the page. Starting the app also resets its sample data. While you edit its frontend code, run `npm --prefix workbench run dev` next to it.

## Testing

```bash
composer test
npm test
```

The example app has tests as well, which run in Google Chrome, in Vue and in React:

```bash
npm --prefix workbench ci
npm --prefix workbench test
```

Run `npm run build` after changing the frontend code, since `dist` is a part of the package. The example app uses `dist` as well.

## Changelog

Please see [CHANGELOG](CHANGELOG.md) for more information on what has changed recently.

## Security Vulnerabilities

Please review [our security policy](.github/SECURITY.md) on how to report security vulnerabilities.

## Credits

This package was highly inspired by [momentum-modal](https://github.com/lepikhinb/momentum-modal)

- [emargareten](https://github.com/emargareten)
- [All Contributors](../../contributors)

## License

The MIT License (MIT). Please see [License File](LICENSE.md) for more information.
