import { Head, Link } from '@inertiajs/react'

export default function Index({ people }) {
  return (
    <>
      <Head title="People" />

      <h1 className="font-display text-3xl font-semibold tracking-tight">Who’s doing what</h1>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {people.map((person) => (
          <li key={person.id}>
            <Link href={`/people/${person.id}`} className="block rounded-xl border border-tile-200 bg-white p-4 hover:border-tile-500">
              <span className="block font-medium">{person.name}</span>
              <span className="mt-0.5 flex justify-between text-sm text-tile-500">
                <span>{person.role}</span>
                <span className="tabular-nums">{person.open_tasks_count} open</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
