import { Deferred, Head, Link, router, useForm } from '@inertiajs/react'
import { modalData, useModal } from 'inertia-modal/react'
import { useEffect } from 'react'
import { updateTaskInList } from '../../../updateTaskInList.js'
import SidePanel from '../../Components/SidePanel.jsx'

// Modals that open from here come back to this task when they close.
const returnHere = { 'X-Inertia-Modal-Return': 'true' }

function Comments({ comments }) {
  if (comments.length === 0) {
    return <p className="mt-3 text-sm text-tile-500">No comments on this task.</p>
  }

  return (
    <ul className="mt-3 space-y-4 text-sm">
      {comments.map((item) => (
        <li key={item.id}>
          <p><span className="font-medium">{item.author.name}</span> <span className="text-tile-500">{item.when}</span></p>
          <p className="mt-0.5 leading-relaxed">{item.body}</p>
        </li>
      ))}
    </ul>
  )
}

export default function Show({ task, comments }) {
  const { close } = useModal()
  const comment = useForm({ body: '' })

  // The server marks a task as read when it opens. This waits for the comments, since Inertia
  // drops an answer that arrives while something else changes the page.
  useEffect(() => {
    if (comments) {
      updateTaskInList(router, task.id, { unread: false })
    }
  }, [task.id, comments])

  const toggle = () => {
    const done = !task.done

    router.put(`/tasks/${task.id}`, { ...task, done }, {
      // Loads the task in the modal and the counts of the page behind it in one visit.
      only: [modalData('task'), 'stats'],
      onSuccess: () => updateTaskInList(router, task.id, { done }),
    })
  }

  const remove = () => router.delete(`/tasks/${task.id}`)

  const send = (event) => {
    event.preventDefault()

    comment.post(`/tasks/${task.id}/comments`, {
      only: [modalData('comments')],
      onSuccess: () => comment.reset(),
    })
  }

  return (
    <>
      <Head title={task.title} />

      <SidePanel label="Task">
        <div className="flex items-center gap-2">
          <button type="button" className="button-quiet" onClick={toggle}>{task.done ? 'Reopen' : 'Mark as done'}</button>
          <Link href={`/tasks/${task.id}/edit`} headers={returnHere} className="button-quiet">Edit</Link>
          <button type="button" className="button-quiet" onClick={remove}>Delete</button>
          <button type="button" className="ml-auto cursor-pointer rounded-md px-2 py-1 text-sm text-tile-500 hover:text-tile-950" onClick={close}>Close</button>
        </div>

        <h2 className={`mt-6 font-display text-2xl leading-tight font-semibold tracking-tight ${task.done ? 'text-tile-500 line-through' : ''}`}>
          {task.title}
        </h2>
        <p className="mt-2 text-sm">
          Assigned to <Link href={`/people/${task.assignee.id}`} headers={returnHere} className="text-link">{task.assignee.name}</Link>
        </p>
        {task.description && <p className="mt-4 text-sm leading-relaxed whitespace-pre-line">{task.description}</p>}

        <h3 className="mt-8 text-sm font-medium">Comments</h3>
        <Deferred data={modalData('comments')} fallback={<p className="mt-3 text-sm text-tile-500">Loading comments…</p>}>
          {() => <Comments comments={comments} />}
        </Deferred>

        <form className="mt-6" onSubmit={send}>
          <textarea
            rows="2"
            value={comment.data.body}
            onChange={(event) => comment.setData('body', event.target.value)}
            className="field"
            placeholder="Write a comment"
            aria-label="Comment"
          />
          {comment.errors.body && <p className="mt-1 text-sm text-red-700">{comment.errors.body}</p>}
          <button type="submit" className="button mt-2" disabled={comment.processing}>Add comment</button>
        </form>
      </SidePanel>
    </>
  )
}
