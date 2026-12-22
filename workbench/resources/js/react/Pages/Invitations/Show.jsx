import { Head } from '@inertiajs/react'
import { useModal } from 'inertia-modal/react'
import ModalDialog from '../../Components/ModalDialog.jsx'

export default function Show({ person }) {
  const { close } = useModal()

  return (
    <>
      <Head title="Invitation accepted" />

      <ModalDialog title={`${person.name} joined the team`}>
        <p className="mt-2 text-sm leading-relaxed">
          They start as {person.role.toLowerCase()}. You can assign tasks to them from now on.
        </p>
        <div className="mt-6 flex justify-end">
          <button type="button" className="button" onClick={close}>See the team</button>
        </div>
      </ModalDialog>
    </>
  )
}
