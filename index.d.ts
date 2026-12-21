import type { router } from '@inertiajs/vue3'
import type { Component, Plugin, Ref, VNode } from 'vue'

export interface ModalPluginOptions {
    resolve: (name: string) => Promise<unknown> | unknown
}

export const modal: Plugin<[ModalPluginOptions]>

export const Modal: Component

export function useModal(): {
    show: Ref<boolean>
    vnode: Ref<VNode | false | undefined>
    close: () => void
    redirect: (options?: Parameters<typeof router.visit>[1]) => void
    props: Ref<Record<string, unknown> | undefined>
}
