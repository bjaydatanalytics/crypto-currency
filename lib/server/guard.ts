import 'server-only'
import type { NextResponse } from 'next/server'
import type { User } from '@/db/schema'
import { forbidden, unauthorized } from './api'
import { getCurrentSession } from './session'

/**
 * Route guards.
 *
 * Authorization is evaluated here, on the server, on every request. Middleware
 * alone is not sufficient: it can be bypassed by direct route invocation in
 * some deployment topologies, and it cannot see the database. Treat the
 * middleware check as a fast redirect for humans and these guards as the real
 * control.
 */

export type GuardResult =
  | { ok: true; user: User; sessionId: string }
  | { ok: false; response: NextResponse }

/**
 * Requires a signed-in account.
 *
 * This is now the only gate on everything a customer can do, including
 * money movement. Two guards that used to sit in front of it were removed at
 * the operator's instruction:
 *
 *   requireVerifiedUser  — email confirmation, removed with that feature
 *   requireKycVerified   — identity verification, removed with KYC
 *
 * Each was collapsed into this one rather than left as a pass-through,
 * because a guard whose name promises a check it no longer performs is worse
 * than no guard: the next person reading a route sees an assurance that does
 * not exist.
 */
export async function requireUser(): Promise<GuardResult> {
  const session = await getCurrentSession()
  if (!session) return { ok: false, response: unauthorized() }
  return { ok: true, user: session.user, sessionId: session.sessionId }
}

/** Requires an admin role. Checked against the database row, not a cookie claim. */
export async function requireAdmin(): Promise<GuardResult> {
  const result = await requireUser()
  if (!result.ok) return result

  if (result.user.role !== 'admin') {
    // 404 rather than 403: don't confirm that an admin surface exists here.
    return { ok: false, response: forbidden('Not found.') }
  }
  return result
}

/** Strips sensitive columns before a user row crosses the network. */
export function publicUser(user: User) {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    country: user.country,
    phone: user.phone,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  }
}

export type PublicUser = ReturnType<typeof publicUser>
