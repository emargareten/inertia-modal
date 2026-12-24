import { Deferred, Head, InfiniteScroll, Link, router } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createTaskFilter } from '../../../createTaskFilter.js'

export default function Index({ filters: { status, search }, tasks, stats }) {
  const [filters, setFilters] = useState({ status, search })
  const [filtered, setFiltered] = useState(0)
  const taskFilter = useRef()

  useEffect(() => {
    // Right away, before the user scrolls the list that this replaces.
    taskFilter.current = createTaskFilter(router, () => flushSync(() => setFiltered((count) => count + 1)))

    return () => taskFilter.current.stop()
  }, [])

  const filter = (changes, wait) => {
    const newFilters = { ...filters, ...changes }

    setFilters(newFilters)
    taskFilter.current.filter(newFilters, wait)
  }

  return (
    <>
      <Head title="Tasks" />

      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Before we open</h1>
        <p className="text-sm text-tile-500 tabular-nums">
          <Deferred data="stats" fallback="Counting tasks…">
            {() => <span data-test="stats">{stats.open} open, {stats.done} done, {stats.unread} unread</span>}
          </Deferred>
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <fieldset className="flex rounded-md border border-tile-200 bg-white p-0.5 text-sm">
          <legend className="sr-only">Show</legend>
          {[['all', 'All'], ['open', 'Open'], ['done', 'Done']].map(([value, label]) => (
            <label
              key={value}
              className="cursor-pointer rounded px-3 py-1.5 has-checked:bg-tile-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-tile-700"
            >
              <input
                type="radio"
                name="status"
                value={value}
                checked={filters.status === value}
                onChange={() => filter({ status: value })}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </fieldset>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => filter({ search: event.target.value }, 250)}
          className="field max-w-60"
          placeholder="Search tasks"
          aria-label="Search tasks"
        />
      </div>

      {/* Starts over with every filter, so that it drops a page of the previous tasks that is still loading. */}
      <InfiniteScroll
        key={filtered}
        data="tasks"
        preserveUrl
        className="mt-5"
        loading={<p className="py-4 text-center text-sm text-tile-500">Loading more tasks…</p>}
      >
        <ul className="divide-y divide-tile-100 overflow-hidden rounded-xl border border-tile-200 bg-white">
          {tasks.data.map((task) => (
            <li key={task.id}>
              <Link href={`/tasks/${task.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-tile-50 focus-visible:-outline-offset-2">
                <span className={`size-2 shrink-0 rounded-full ${task.unread ? 'bg-butter' : ''}`} />
                <span className={`min-w-0 truncate ${task.unread ? 'font-medium' : ''} ${task.done ? 'text-tile-500 line-through' : ''}`}>
                  {task.title}
                </span>
                {task.unread && <span className="sr-only">Unread</span>}
                <span className="ml-auto shrink-0 text-sm text-tile-500">{task.assignee.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        {tasks.data.length === 0 && <p className="py-10 text-center text-sm text-tile-500">No tasks match this search.</p>}
      </InfiniteScroll>
    </>
  )
}
