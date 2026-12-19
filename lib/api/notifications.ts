/** In-app notifications for the signed-in account. */

import { request } from './client'

export type NotificationKind =
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'deposit_pending_review'

export interface NotificationView {
  id: string
  kind: NotificationKind
  title: string
  body: string
  href: string | null
  read: boolean
  createdAt: string
}

export async function fetchNotifications(): Promise<{
  items: NotificationView[]
  unread: number
}> {
  return request('/notifications')
}

export async function markNotificationsRead(): Promise<{ marked: number }> {
  return request('/notifications', { method: 'POST' })
}
