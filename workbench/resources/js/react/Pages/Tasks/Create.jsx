import { Head, useForm } from '@inertiajs/react'
import { modalData, useModal } from 'inertia-modal/react'
import ModalDialog from '../../Components/ModalDialog.jsx'
import TaskFields from '../../Components/TaskFields.jsx'

export default function Create({ people }) {
  const { close } = useModal()
  const form = useForm({ title: '', description: '', assignee_id: null })

  const save = (event) => {
    event.preventDefault()

    // Only loads the props of the modal, so that it stays mounted and can animate out. The
    // page behind it gets the new task when the modal has closed.
    form.post('/tasks', { only: [modalData()], onSuccess: close })
  }

  return (
    <>
      <Head title="Add task" />

      <ModalDialog title="Add a task">
        <form className="mt-5 space-y-4" onSubmit={save}>
          <TaskFields form={form} people={people} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="button-quiet" onClick={() => close({ refresh: false })}>Cancel</button>
            <button type="submit" className="button" disabled={form.processing}>Add task</button>
          </div>
        </form>
      </ModalDialog>
    </>
  )
}
