import { ok, withErrorHandling } from '@/lib/server/api'
import { requireUser } from '@/lib/server/guard'
import { listNotifications, markAllRead } from '@/lib/server/notifications'

/**
 * The signed-in account's own notifications.
 *
 * Scoped to the session's user id in the query itself, so there is no path
 * where a missing ownership check could expose somebody else's.
 */
export const GET = withErrorHandling(async () => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  return ok(await listNotifications(guard.user.id))
})

/** POST — mark everything read. Used when the bell is opened. */
export const POST = withErrorHandling(async () => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  return ok({ marked: await markAllRead(guard.user.id) })
})
