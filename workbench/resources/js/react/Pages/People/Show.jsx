import { Head, Link } from '@inertiajs/react'
import { useModal } from 'inertia-modal/react'
import ModalDialog from '../../Components/ModalDialog.jsx'

export default function Show({ person, tasks }) {
  const { close } = useModal()

  return (
    <>
      <Head title={person.name} />

      <ModalDialog title={person.name}>
        <p className="mt-1 text-sm text-tile-500">{person.role}</p>

        <h3 className="mt-5 text-sm font-medium">Open tasks</h3>
        {tasks.length > 0 ? (
          <ul className="mt-2 divide-y divide-tile-100 text-sm">
            {tasks.map((task) => (
              <li key={task.id}>
                <Link href={`/tasks/${task.id}`} headers={{ 'X-Inertia-Modal-Return': 'true' }} className="block py-2 hover:text-tile-700">
                  {task.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-tile-500">Nothing left to do.</p>
        )}

        <div className="mt-6 flex justify-end">
          <button type="button" className="button-quiet" onClick={close}>Close</button>
        </div>
      </ModalDialog>
    </>
  )
}
