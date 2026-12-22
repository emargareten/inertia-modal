import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from '@headlessui/react'
import { useModal } from 'inertia-modal/react'

/**
 * A modal as a dialog. It leaves the modal once it has animated out.
 */
export default function ModalDialog({ title, children }) {
  const { show, close, redirect } = useModal()

  return (
    <Transition appear show={show} afterLeave={() => redirect()}>
      <Dialog className="relative z-30" onClose={close}>
        <TransitionChild>
          <div className="fixed inset-0 bg-tile-950/45 transition duration-200 data-closed:opacity-0 data-leave:duration-150" />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-start justify-center px-5 py-[12vh]">
            <TransitionChild>
              <DialogPanel className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl transition duration-200 data-closed:translate-y-3 data-closed:opacity-0 data-leave:duration-150">
                <DialogTitle className="font-display text-xl font-semibold tracking-tight">{title}</DialogTitle>
                {children}
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  )
}
