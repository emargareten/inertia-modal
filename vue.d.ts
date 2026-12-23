import type { router } from '@inertiajs/vue3'
import type { Component, Plugin, Ref, VNode } from 'vue'

export interface ModalPluginOptions {
    /** Loads the component of a modal. By default, modals load like the pages of the app. */
    resolve?: (name: string) => Promise<unknown> | unknown
}

export const modal: Plugin<[ModalPluginOptions?]>

export const Modal: Component

/**
 * Get the path of a modal prop, or of several, for partial visits and Inertia's components.
 */
export function modalData(name: string): string
export function modalData(names: string[]): string[]

export function useModal(): {
    show: Ref<boolean>
    vnode: Ref<VNode | false | undefined>
    close: () => void
    redirect: (options?: Parameters<typeof router.visit>[1]) => void
    props: Ref<Record<string, unknown> | undefined>
}
