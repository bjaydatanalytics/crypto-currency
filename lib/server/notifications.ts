import 'server-only'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { notifications, users } from '@/db/schema'

/**
 * In-app notifications.
 *
 * A notification is a nudge toward a record that lives elsewhere, never the
 * record itself. Nothing reads these to decide anything — losing one costs a
 * prompt, not data — which is why every write here is allowed to fail quietly
 * rather than take down the action that triggered it.
 *
 * They sit alongside email: email reaches somebody who is away, the bell
 * reaches somebody who is signed in. A deposit approval sends both.
 */

export type NotificationKind =
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'deposit_pending_review'
  /** Interest an operator credited by hand, outside any contract. */
  | 'interest_credited'

export interface NotificationView {
  id: string
  kind: NotificationKind
  title: string
  body: string
  href: string | null
  read: boolean
  createdAt: string
}

interface NotifyInput {
  userId: string
  kind: NotificationKind
  title: string
  body: string
  href?: string
  /**
   * Also send it by email. Off by default — most notifications are a nudge
   * somebody will see next time they look, and mailing every one of them is
   * how an account ends up in a spam folder.
   */
  email?: boolean
  /** Button text in the email. Ignored without `href`. */
  ctaLabel?: string
}

/**
 * Emails one notification, by user id.
 *
 * Separate from the insert so a dead mail transport cannot stop the bell entry
 * being written, and so neither can stop the caller.
 */
async function emailNotification(
  userId: string,
  input: Pick<NotifyInput, 'title' | 'body' | 'href' | 'ctaLabel'>,
): Promise<void> {
  try {
    const [recipient] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)

    if (!recipient) return

    const { sendNoticeEmail } = await import('./mailer')
    await sendNoticeEmail({
      to: recipient.email,
      title: input.title,
      body: input.body,
      href: input.href,
      ctaLabel: input.ctaLabel,
    })
  } catch (error) {
    console.error('[notifications] could not email notification:', error)
  }
}

/**
 * Sends one notification.
 *
 * Swallows its own failures. The caller is always in the middle of something
 * that matters more — crediting a deposit, recording a request — and a
 * notification insert must never roll that back.
 */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    await db.insert(notifications).values({
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      href: input.href ?? null,
    })
  } catch (error) {
    console.error('[notifications] could not write notification:', error)
  }

  if (input.email) await emailNotification(input.userId, input)
}

/**
 * Sends the same notification to every operator.
 *
 * One row each rather than a single broadcast row, because "read" belongs to
 * a person. Two admins should not mark each other's bell as read.
 */
export async function notifyAdmins(input: Omit<NotifyInput, 'userId'>): Promise<void> {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.status, 'active')))

    if (admins.length === 0) return

    await db.insert(notifications).values(
      admins.map((admin) => ({
        userId: admin.id,
        kind: input.kind,
        title: input.title,
        body: input.body,
        href: input.href ?? null,
      })),
    )

    if (input.email) {
      /*
       * Sequential, not Promise.all. Operator counts are small, and a provider
       * that rate-limits a burst would drop exactly the mail that says money
       * is waiting on somebody.
       */
      for (const admin of admins) await emailNotification(admin.id, input)
    }
  } catch (error) {
    console.error('[notifications] could not notify admins:', error)
  }
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

export async function listNotifications(
  userId: string,
  limit = 20,
): Promise<{ items: NotificationView[]; unread: number }> {
  const [rows, [unread]] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(Math.min(50, Math.max(1, limit))),

    db
      .select({ value: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt))),
  ])

  return {
    items: rows.map((row) => ({
      id: row.id,
      kind: row.kind as NotificationKind,
      title: row.title,
      body: row.body,
      href: row.href,
      read: row.readAt !== null,
      createdAt: row.createdAt.toISOString(),
    })),
    unread: unread?.value ?? 0,
  }
}

/**
 * Marks everything unread as read for one person.
 *
 * Scoped by user id in the statement itself rather than checking ownership
 * first — one query, and no path where a missing check could mark somebody
 * else's notifications.
 */
export async function markAllRead(userId: string): Promise<number> {
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id })

  return updated.length
}
