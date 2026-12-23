<!DOCTYPE html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Inertia Modal example</title>
        <link rel="icon" href="data:,">
        {{-- Also loads the component of the page, like the starter kits of Laravel do. --}}
        @if (request()->cookie('framework') === 'react')
            @viteReactRefresh
            @vite(['resources/js/react/app.jsx', "resources/js/react/Pages/{$page['component']}.jsx"], 'workbench')
        @else
            @vite(['resources/js/vue/app.js', "resources/js/vue/Pages/{$page['component']}.vue"], 'workbench')
        @endif
        @inertiaHead
    </head>
    <body>
        @inertia
    </body>
</html>
