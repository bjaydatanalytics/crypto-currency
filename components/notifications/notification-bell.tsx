'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Bell } from 'lucide-react'
import { Dropdown } from '@/components/ui/dropdown'
import {
  fetchNotifications,
  markNotificationsRead,
  type NotificationView,
} from '@/lib/api/notifications'
import { cn, relativeTime } from '@/lib/utils'

/**
 * The notification bell.
 *
 * One component for both panels: `/api/notifications` is scoped to whoever is
 * signed in, so an operator sees operator notifications and a customer sees
 * their own without this needing to know which it is.
 *
 * Opening the panel marks everything read. That is deliberate — the unread
 * count exists to say "something happened since you last looked", and the act
 * of looking answers it. Per-item read state would mean an operator with a
 * dozen deposits to approve has to dismiss each one as well as act on it.
 *
 * Polling, not sockets. A minute of staleness on a nudge is acceptable; the
 * records these point at are always fetched fresh by the page they link to.
 */

const POLL_INTERVAL_MS = 60_000

function NotificationRow({
  item,
  onNavigate,
}: {
  item: NotificationView
  onNavigate: () => void
}) {
  const body = (
    <div
      className={cn(
        'rounded-lg px-3 py-2.5 transition-colors',
        item.href && 'hover:bg-elevate/[0.06]',
        !item.read && 'bg-accent/[0.06]',
      )}
    >
      <div className="flex items-baseline gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium text-ink">{item.title}</p>
        <span className="shrink-0 text-[11px] text-muted">{relativeTime(item.createdAt)}</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">{item.body}</p>
    </div>
  )

  if (!item.href) return body

  return (
    <Link href={item.href} onClick={onNavigate} className="block">
      {body}
    </Link>
  )
}

export function NotificationBell() {
  const [items, setItems] = useState<NotificationView[]>([])
  const [unread, setUnread] = useState(0)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await fetchNotifications()
      setItems(data.items)
      setUnread(data.unread)
    } catch {
      /*
       * Silent. A bell that cannot reach the server should go quiet, not put
       * an error banner across the top of every page in the panel.
       */
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [load])

  /** Clears the badge straight away, then tells the server. */
  async function open() {
    if (unread === 0) return
    setUnread(0)
    setItems((current) => current.map((item) => ({ ...item, read: true })))
    try {
      await markNotificationsRead()
    } catch {
      // The badge reappears on the next poll if this failed.
    }
  }

  return (
    <Dropdown
      label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
      menuClassName="w-[min(92vw,360px)] p-1.5"
      trigger={
        <span
          onClick={() => void open()}
          className="relative flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-elevate/5 hover:text-ink"
        >
          <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-negative px-1 text-[10px] font-semibold leading-none text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </span>
      }
    >
      {(close) => (
        <>
          <div className="px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Notifications
            </p>
          </div>
          <div className="max-h-[min(70vh,420px)] overflow-y-auto">
            {!loaded ? (
              <p className="px-3 py-6 text-center text-sm text-muted">Loading…</p>
            ) : items.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted">Nothing yet.</p>
            ) : (
              items.map((item) => (
                <NotificationRow key={item.id} item={item} onNavigate={close} />
              ))
            )}
          </div>
        </>
      )}
    </Dropdown>
  )
}
