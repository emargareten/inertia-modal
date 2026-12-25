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
 */
export function modalData(name?: string): string
export function modalData(names: string[]): string[]

export function useModal(): {
    show: Ref<boolean>
    vnode: Ref<VNode | false | undefined>
    close: () => void
    leave: (options?: Parameters<typeof router.visit>[1]) => void
    props: Ref<Record<string, unknown> | undefined>
}

/**
 * The URL of the page itself, such as `/users?tab=details`, also while a modal is open over it.
 * `usePage().url` and the address bar have the one of the modal then.
 */
export function usePageUrl(): Readonly<Ref<string>>
