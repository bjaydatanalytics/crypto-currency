import { Info, TrendingUp } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/dashboard-header'
import { DepositAddressPanel } from '@/components/dashboard/deposit-address-panel'
import { DepositButton } from '@/components/dashboard/deposit-button'
import { PendingDeposits } from '@/components/dashboard/pending-deposits'
import { TransactionHistory } from '@/components/dashboard/transaction-history'
import { Card, CardBody } from '@/components/ui/card'
import { ButtonLink } from '@/components/ui/button'

export default function DepositsPage() {
  return (
    <>
      <DashboardHeader title="Deposits" />

      <div className="space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">Deposit Funds</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Add funds using our system&apos;s gateway. The deposited amount is credited to your
              deposit wallet, and you invest from that wallet.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DepositButton />
            <ButtonLink href="/dashboard/investments/plans" variant="secondary">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              Invest available balance
            </ButtonLink>
          </div>
        </div>

        <PendingDeposits />

        <DepositAddressPanel />

        <Card className="border-warn/25 bg-warn/[0.05]">
          <CardBody className="flex items-start gap-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-ink/75">
              Support will never ask you to deposit to a different address, to a &quot;verification&quot;
              wallet, or to send funds to prove ownership. Any such request is fraud. The only
              address we will ever ask you to use is the one shown above.
            </p>
          </CardBody>
        </Card>

        <TransactionHistory remark="deposit" title="Deposit history" />
      </div>
    </>
  )
}
