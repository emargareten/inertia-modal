// One bundle per framework, so an app only loads the adapter it uses.
export default [
    {
        input: 'js/index.js',
        output: {
            file: 'dist/inertia-modal.js',
            format: 'es',
        },
        external: ['@inertiajs/vue3', 'vue'],
    },
    {
        input: 'js/react/index.js',
        output: {
            file: 'dist/react.js',
            format: 'es',
        },
        external: ['@inertiajs/react', 'react'],
    },
]
