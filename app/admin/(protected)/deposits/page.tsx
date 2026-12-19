import { AdminShell } from '@/components/admin/admin-shell'
import { DepositRequestQueue } from '@/components/admin/deposit-request-queue'
import { DepositReview } from '@/components/admin/deposit-review'

/**
 * Two queues, deliberately stacked rather than merged.
 *
 * The top one holds customer claims — somebody pressed Done and said they sent
 * funds. Approving one credits the stated amount without verification.
 *
 * The bottom one holds transfers an operator recorded from what they observed,
 * which still have to clear confirmations before they can be credited.
 *
 * Collapsing them into one list would put the unverified rows and the
 * evidence-backed ones under the same heading, which is exactly the thing an
 * operator must not lose track of.
 */
export default function AdminDepositsPage() {
  return (
    <AdminShell
      data="live"
      title="Deposits"
      description="Approve customer deposit requests, and credit transfers you have recorded"
    >
      <div className="space-y-8">
        <DepositRequestQueue />
        <DepositReview />
      </div>
    </AdminShell>
  )
}
