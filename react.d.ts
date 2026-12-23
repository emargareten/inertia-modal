import type { router, usePage } from '@inertiajs/react'
import type { FunctionComponent } from 'react'

export interface ModalSetupOptions {
    /** Loads the component of a modal. By default, modals load like the pages of the app. */
    resolve?: (name: string) => Promise<unknown> | unknown
    /** The first page: `props.initialPage` in the `setup` callback, `page` in `withApp` (Inertia 3.3+). */
    page: ReturnType<typeof usePage>
}

/**
 * Set up modals with the first page. Call this once, in the `setup` or `withApp` callback of
 * `createInertiaApp()`.
 */
export function setupModal(options: ModalSetupOptions): void

/**
 * Renders the modal of the page. Put it in a persistent layout, inside Inertia's app.
 */
export const Modal: FunctionComponent

/**
 * Get the path of a modal prop, or of several, for partial visits and Inertia's components.
 */
export function modalData(name: string): string
export function modalData(names: string[]): string[]

export function useModal(): {
    show: boolean
    props: Record<string, unknown> | undefined
    close: () => void
    redirect: (options?: Parameters<typeof router.visit>[1]) => void
}
