import type { router } from '@inertiajs/react'
import type { ComponentType, ReactElement, ReactNode } from 'react'

export interface ModalSetupOptions {
    /** Renders around the modals, such as with the providers of the layout. Gets them as `children`. */
    wrapper?: ComponentType<{ children: ReactNode }>
    /** Loads the component of a modal. By default, modals load like the pages of the app. */
    resolve?: (name: string) => Promise<unknown> | unknown
}

/**
 * Set up modals. Takes the element of Inertia's `App` and returns the one to render, with the
 * modals after the page. Call this once, in the `setup` or `withApp` callback of
 * `createInertiaApp()`.
 */
export function setupModal(app: ReactElement, options?: ModalSetupOptions): ReactElement

/**
 * Get the path of a modal prop, or of several, for partial visits and Inertia's components.
 * Without a name, it stands for all props of the modal.
 */
export function modalData(name?: string): string
export function modalData(names: string[]): string[]

export function useModal(): {
    show: boolean
    props: Record<string, unknown> | undefined
    close: () => void
    leave: (options?: Parameters<typeof router.visit>[1]) => void
}

/**
 * The URL of the page itself, such as `/users?tab=details`, also while a modal is open over it.
 * `usePage().url` and the address bar have the one of the modal then.
 */
export function usePageUrl(): string
