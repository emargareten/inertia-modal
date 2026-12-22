import { Head, router, useForm } from '@inertiajs/react'
import { modalData, useModal } from 'inertia-modal/react'
import { updateTaskInList } from '../../../updateTaskInList.js'
import ModalDialog from '../../Components/ModalDialog.jsx'
import TaskFields from '../../Components/TaskFields.jsx'

export default function Edit({ task, people }) {
  const { close } = useModal()
  const form = useForm({
    title: task.title,
    description: task.description,
    assignee_id: task.assignee_id,
    done: task.done,
  })

  const save = (event) => {
    event.preventDefault()

    form.put(`/tasks/${task.id}`, {
      // Keeps the modal mounted, so that it can animate out.
      only: [modalData('task')],
      onSuccess: () => {
        updateTaskInList(router, task.id, {
          title: form.data.title,
          assignee: people.find((person) => person.id === form.data.assignee_id),
        })
        close()
      },
    })
  }

  return (
    <>
      <Head title="Edit task" />

      <ModalDialog title="Edit task">
        <form className="mt-5 space-y-4" onSubmit={save}>
          <TaskFields form={form} people={people} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="button-quiet" onClick={close}>Cancel</button>
            <button type="submit" className="button" disabled={form.processing}>Save task</button>
          </div>
        </form>
      </ModalDialog>
    </>
  )
}
