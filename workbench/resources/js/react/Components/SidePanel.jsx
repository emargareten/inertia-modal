import { Transition } from '@headlessui/react'
import { useModal } from 'inertia-modal/react'
import { useEffect } from 'react'

/**
 * A modal as a panel next to the page. It doesn't cover the page, so you can still scroll,
 * filter and open other tasks while it is open.
 */
export default function SidePanel({ label, children }) {
  const { show, close, redirect } = useModal()

  useEffect(() => {
    // Escape clears a search field, such as the one of the page next to the panel.
    const closeOnEscape = (event) => event.key === 'Escape' && event.target.type !== 'search' && close()

    window.addEventListener('keydown', closeOnEscape)

    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [close])

  return (
    <Transition appear show={show} afterLeave={() => redirect()}>
      <aside
        aria-label={label}
        className="fixed top-14 right-0 bottom-0 z-10 w-full max-w-md overflow-y-auto border-l border-tile-200 bg-white p-6 shadow-xl transition duration-200 ease-out data-closed:translate-x-6 data-closed:opacity-0 data-leave:duration-150 data-leave:ease-in"
      >
        {children}
      </aside>
    </Transition>
  )
}
