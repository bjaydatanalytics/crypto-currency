'use client'

import { useCallback, useEffect, useState } from 'react'
import { Receipt, Search } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/dashboard-header'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { SkeletonRows } from '@/components/ui/skeleton'
import {
  listMyTransactions,
  REMARK_LABELS,
  type Remark,
  type TransactionHistoryPage,
} from '@/lib/api/transaction-history'
import { cn, formatDate, formatWithUnit } from '@/lib/utils'

/**
 * My transaction history.
 *
 * Every filter is applied by the server, so the count under the heading is the
 * count of what matched — not of everything, and not of the current page.
 *
 * The remark list offers only movements the ledger can actually produce.
 * "Registration bonus" and "Referral commission" are deliberately absent:
 * nothing in the system creates either, so they would be options that never
 * match. They belong here on the day the feature that produces them ships.
 */

const WALLETS = [
  { value: 'all', label: 'All' },
  { value: 'deposit', label: 'Deposit wallet' },
  { value: 'interest', label: 'Interest wallet' },
]

const DIRECTIONS = [
  { value: 'all', label: 'All' },
  { value: 'plus', label: 'Plus' },
  { value: 'minus', label: 'Minus' },
]

const REMARKS = [
  { value: 'any', label: 'Any' },
  ...Object.entries(REMARK_LABELS).map(([value, label]) => ({ value, label })),
]

/** Trims the ledger's full-scale decimals without touching the value. */
function trimZeros(value: string): string {
  const bare = value.startsWith('-') ? value.slice(1) : value
  const trimmed = bare.includes('.') ? bare.replace(/\.?0+$/, '') : bare
  return trimmed || '0'
}

export default function TransactionsPage() {
  const [data, setData] = useState<TransactionHistoryPage | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const [wallet, setWallet] = useState('all')
  const [direction, setDirection] = useState('all')
  const [remark, setRemark] = useState('any')
  const [page, setPage] = useState(1)

  const load = useCallback(async () => {
    try {
      setData(null)
      const result = await listMyTransactions({
        search: applied,
        wallet: wallet as 'all' | 'deposit' | 'interest',
        direction: direction as 'all' | 'plus' | 'minus',
        remark: remark as Remark | 'any',
        page,
      })
      setData(result)
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load your transactions.')
      setData({ items: [], page: 1, pageSize: 15, total: 0 })
    }
  }, [applied, wallet, direction, remark, page])

  useEffect(() => {
    void load()
  }, [load])

  /** Any filter change restarts paging; page 3 of a new filter is meaningless. */
  function change(set: (value: string) => void, value: string) {
    set(value)
    setPage(1)
  }

  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <>
      <DashboardHeader title="Transactions" />

      <div className="space-y-5 p-4 sm:p-6">
        <div>
          <p className="text-[13px] text-muted">Transaction</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink">
            My Transactions History
          </h1>
        </div>

        {/* ---------- Filters ---------- */}
        <Card>
          <CardBody className="space-y-4">
            <form
              onSubmit={(event) => {
                event.preventDefault()
                setApplied(search)
                setPage(1)
              }}
            >
              <Input
                label="Transaction number"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Transaction number"
                icon={<Search className="h-4 w-4" aria-hidden="true" />}
                hint="Search the reference shown on each row, or any wording in its description."
              />
            </form>

            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Wallet"
                options={WALLETS}
                value={wallet}
                onChange={(event) => change(setWallet, event.target.value)}
              />
              <Select
                label="Type"
                options={DIRECTIONS}
                value={direction}
                onChange={(event) => change(setDirection, event.target.value)}
              />
              <Select
                label="Remark"
                options={REMARKS}
                value={remark}
                onChange={(event) => change(setRemark, event.target.value)}
              />
            </div>

            {(applied || wallet !== 'all' || direction !== 'all' || remark !== 'any') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setApplied('')
                  setWallet('all')
                  setDirection('all')
                  setRemark('any')
                  setPage(1)
                }}
                className="text-[13px] text-accent transition-colors hover:text-accent-bright"
              >
                Clear all filters
              </button>
            )}
          </CardBody>
        </Card>

        {loadError && (
          <Card className="border-negative/30 bg-negative/[0.05]">
            <CardBody>
              <p className="text-sm font-medium text-negative">Could not load your transactions</p>
              <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
              <Button variant="secondary" className="mt-4" onClick={() => void load()}>
                Try again
              </Button>
            </CardBody>
          </Card>
        )}

        {/* ---------- Results ---------- */}
        {data === null ? (
          <Card>
            <CardBody>
              <SkeletonRows rows={4} />
            </CardBody>
          </Card>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
            title="No transactions match"
            description={
              applied || wallet !== 'all' || direction !== 'all' || remark !== 'any'
                ? 'Nothing matches these filters. Clear them to see your full history.'
                : 'Your account has no ledger activity yet. Deposits, investments and payouts all appear here.'
            }
          />
        ) : (
          <>
            <p className="text-[13px] text-muted">
              {data.total} {data.total === 1 ? 'transaction' : 'transactions'}
            </p>

            <ul className="space-y-3">
              {data.items.map((tx) => (
                <li key={`${tx.id}-${tx.assetId}`}>
                  <Card className="p-4 shadow-card">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{tx.remarkLabel}</p>
                        <p className="mt-1 text-[13px] text-muted">
                          {tx.wallet === 'interest' ? 'Interest wallet' : 'Deposit wallet'}
                          <span className="mx-1.5">·</span>
                          {formatDate(tx.date, 'datetime')}
                        </p>
                        <p className="num mt-1 text-xs text-muted">#{tx.reference}</p>
                        {tx.description && (
                          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                            {tx.description}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <p
                          className={cn(
                            'num text-base font-semibold',
                            tx.direction === 'plus' ? 'text-positive' : 'text-negative',
                          )}
                        >
                          {tx.direction === 'plus' ? '+' : '−'}
                          {formatWithUnit(trimZeros(tx.amount), tx.symbol)}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {tx.direction === 'plus' ? 'Balance added' : 'Balance subtracted'}
                        </p>
                      </div>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>

            {lastPage > 1 && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <p className="text-[13px] text-muted">
                  Page {data.page} of {lastPage}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={data.page >= lastPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  )
}
