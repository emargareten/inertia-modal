import { Transition } from '@headlessui/react'
import { router } from '@inertiajs/react'
import { useEffect, useState } from 'react'

export default function Toast() {
  const [message, setMessage] = useState('')
  const [show, setShow] = useState(false)

  useEffect(() => {
    let timer

    const stopListening = router.on('flash', ({ detail: { flash } }) => {
      if (!flash.message) {
        return
      }

      clearTimeout(timer)
      setMessage(flash.message)
      setShow(true)
      timer = setTimeout(() => setShow(false), 3000)
    })

    return () => {
      stopListening()
      clearTimeout(timer)
    }
  }, [])

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center">
      <Transition show={show}>
        <p className="rounded-md bg-tile-950 px-4 py-2.5 text-sm text-white shadow-lg transition duration-200 data-closed:opacity-0 data-enter:data-closed:translate-y-2">
          {message}
        </p>
      </Transition>
    </div>
  )
}
