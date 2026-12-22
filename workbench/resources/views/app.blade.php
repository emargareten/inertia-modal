<!DOCTYPE html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Inertia Modal example</title>
        <link rel="icon" href="data:,">
        @if (request()->cookie('framework') === 'react')
            @viteReactRefresh
            @vite('resources/js/react/app.jsx', 'workbench')
        @else
            @vite('resources/js/vue/app.js', 'workbench')
        @endif
        @inertiaHead
    </head>
    <body>
        @inertia
    </body>
</html>
