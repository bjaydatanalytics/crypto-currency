import { ok, withErrorHandling } from '@/lib/server/api'
import { requireUser } from '@/lib/server/guard'
import { getReferralSummary } from '@/lib/server/referrals'

/**
 * The signed-in customer's referral code, their downline and what it earned.
 *
 * Referred accounts come back as a first name and surname initial only. A
 * referrer is owed proof that their referral joined and whether it earned
 * them anything — not the contact details of someone who never agreed to
 * share them with another customer.
 */
export const GET = withErrorHandling(async () => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  return ok(await getReferralSummary(guard.user.id))
})
