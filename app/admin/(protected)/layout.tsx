import { gateAdmin } from '@/lib/server/auth-gate'

/**
 * The admin gate.
 *
 * A route group, so it adds nothing to the URL — `/admin/plans` is still
 * `/admin/plans`. Everything inside requires an admin session; `/admin/login`
 * sits outside it and stays reachable.
 *
 * Route handlers under `/api/admin` enforce the same check independently.
 * This gate gets the page, not the data: a page that renders is useless
 * without an API that answers, and the API must never trust that a page was
 * allowed to load.
 */
export default async function AdminProtectedLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await gateAdmin()
  return children
}
