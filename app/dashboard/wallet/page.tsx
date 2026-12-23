'use client'

import { useEffect, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  TrendingUp,
  Wallet as WalletIcon,
} from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/dashboard-header'
import { useDepositDialog } from '@/components/dashboard/deposit-dialog-provider'
import { StatCard } from '@/components/dashboard/stat-card'
import { Button, ButtonLink } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { SkeletonCard } from '@/components/ui/skeleton'
import { CASH_ASSET_ID } from '@/lib/cash'
import { listBalances } from '@/lib/api/wallet'
import type { WalletBalance } from '@/lib/types'
import { formatCurrency } from '@/lib/utils'

/**
 * The customer's balance.
 *
 * One figure, in dollars. This used to render a card per crypto asset, each
 * showing a unit amount above a USD value derived from a live quote — which
 * meant the headline number moved with the market and the same balance read
 * differently from one refresh to the next. Customers hold cash here; the
 * crypto side is a payment rail, not a holding.
 *
 * Available and locked are shown apart because the difference is the one that
 * catches people out: funds committed to a contract or an in-flight withdrawal
 * are theirs, but cannot be spent again until they come back.
 */
export default function WalletPage() {
  const [wallets, setWallets] = useState<WalletBalance[] | null>(null)
  const { openDeposit } = useDepositDialog()

  useEffect(() => {
    let active = true
    listBalances().then(({ data }) => active && setWallets(data))
    return () => {
      active = false
    }
  }, [])

  const cash = wallets?.find((wallet) => wallet.assetId === CASH_ASSET_ID) ?? null
  const available = cash?.available ?? 0
  const locked = cash?.locked ?? 0
  const total = available + locked

  return (
    <>
      <DashboardHeader title="Wallet" />

      <div className="space-y-6 p-4 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Total balance"
            value={formatCurrency(total)}
            icon={<WalletIcon className="h-4 w-4" aria-hidden="true" />}
          />
          <StatCard
            label="Available"
            value={formatCurrency(available)}
            icon={<ArrowDownToLine className="h-4 w-4" aria-hidden="true" />}
            info="Free to invest, withdraw or transfer right now."
          />
          <StatCard
            label="Locked"
            value={formatCurrency(locked)}
            icon={<ArrowUpFromLine className="h-4 w-4" aria-hidden="true" />}
            info="Committed to an open contract or a withdrawal awaiting approval. Still yours, but not spendable until it is released."
          />
        </div>

        {!wallets ? (
          <SkeletonCard />
        ) : (
          <Card>
            <CardBody>
              <p className="text-xs uppercase tracking-wider text-muted">Account balance</p>
              <p className="num mt-2 text-4xl font-semibold tracking-tight text-ink">
                {formatCurrency(total)}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Held in US dollars. Deposits are credited at the amount you send — nothing is
                converted, so this figure does not move with the market.
              </p>

              <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
                <div>
                  <dt className="text-muted">Available</dt>
                  <dd className="num mt-0.5 font-medium text-ink">
                    {formatCurrency(available)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-muted">Locked</dt>
                  <dd className="num mt-0.5 font-medium text-ink">{formatCurrency(locked)}</dd>
                </div>
              </dl>

              <div className="mt-5 grid gap-2 sm:grid-cols-4">
                <Button size="sm" variant="secondary" onClick={openDeposit}>
                  <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                  Deposit
                </Button>
                <ButtonLink href="/dashboard/investments/plans" size="sm">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Invest balance
                </ButtonLink>
                <ButtonLink href="/dashboard/withdrawals" size="sm" variant="secondary">
                  <ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden="true" />
                  Withdraw
                </ButtonLink>
                <ButtonLink href="/dashboard/transfer" size="sm" variant="secondary">
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  Transfer
                </ButtonLink>
              </div>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  )
}
