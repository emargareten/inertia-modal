import type { router } from '@inertiajs/vue3'
import type { Component, Plugin, Ref, VNode } from 'vue'

export interface ModalPluginOptions {
    /** Renders around the modals, such as with the providers of the layout. Has a default slot. */
    wrapper?: Component
    /** Loads the component of a modal. By default, modals load like the pages of the app. */
    resolve?: (name: string) => Promise<unknown> | unknown
}

/**
 * Renders the modals after the page.
 */
export const modal: Plugin<[ModalPluginOptions?]>

/**
 * Get the path of a modal prop, or of several, for partial visits and Inertia's components.
 * Without a name, it stands for all props of the modal.
 *
 * @deprecated Write the full name, such as `'_modal.props.stats'`, or `'_modal.props'` for all props.
 */
export function modalData(name?: string): string
/** @deprecated Write the full names, such as `['_modal.props.stats', '_modal.props.history']`. */
export function modalData(names: string[]): string[]

/**
 * Open a modal without a request, for one that needs nothing from the server. Its route has to
 * exist as well, with the same props, such as for when the user refreshes the page.
 */
export function openModal(url: Parameters<typeof router.visit>[0], component: string, options?: {
    props?: Record<string, unknown>
    /** Such as `X-Inertia-Modal-Return`, to return to the modal that it opens from. */
    headers?: Record<string, string>
}): void

export function useModal(): {
    show: Ref<boolean>
    vnode: Ref<VNode | false | undefined>
    /** `refresh: false` shows the page behind the modal as it is, without loading it again. */
    close: {
        (options?: { refresh?: boolean, visitOptions?: Parameters<typeof router.visit>[1] }): void
        /** As a callback, such as `onSuccess: close`. */
        (value: unknown): void
    }
    leave: (options?: Parameters<typeof router.visit>[1]) => void
    props: Ref<Record<string, unknown> | undefined>
}

/**
 * The URL of the page itself, such as `/users?tab=details`, also while a modal is open over it.
 * `usePage().url` and the address bar have the one of the modal then.
 */
export function usePageUrl(): Readonly<Ref<string>>
