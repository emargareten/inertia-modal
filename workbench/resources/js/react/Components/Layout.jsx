import { Link, router, usePage } from '@inertiajs/react'
import { usePageUrl } from 'inertia-modal/react'
import Toast from './Toast.jsx'

export default function Layout({ children }) {
  const { props: { invitation } } = usePage()
  // The one of the page, also while a modal is open over it.
  const pageUrl = usePageUrl()

  // The server redirects to a modal, which opens over the people page from anywhere.
  const accept = () => router.post(`/invitations/${invitation.id}`)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 bg-tile-700 text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-5 whitespace-nowrap sm:gap-6">
          <Link href="/tasks" className="font-display text-lg font-semibold tracking-tight max-sm:hidden">Mill Street</Link>
          <nav className="flex gap-1 text-sm">
            {[['Tasks', '/tasks'], ['People', '/people']].map(([label, href]) => (
              <Link
                key={href}
                href={href}
                className="rounded-md px-3 py-1.5 hover:bg-tile-800 aria-[current]:bg-tile-800"
                aria-current={pageUrl.startsWith(href) ? 'page' : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          {/* The server loads the page again with the other framework, so this is a plain link. */}
          <p className="ml-auto flex rounded-md bg-tile-800 p-0.5 text-xs">
            <a href="/framework/vue" className="rounded px-2 py-1 hover:bg-tile-700">Vue</a>
            <span aria-current="true" className="rounded bg-white px-2 py-1 font-medium text-tile-800">React</span>
          </p>
          <Link href="/tasks/create" className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-tile-800 hover:bg-tile-100">
            Add task
          </Link>
        </div>
      </header>

      {invitation && (
        <div className="border-b border-tile-200 bg-white">
          <p className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
            {invitation.name} hasn’t answered the invitation yet.
            <button type="button" className="text-link cursor-pointer" onClick={accept}>Accept it for them</button>
          </p>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>

      <Toast />
    </div>
  )
}
