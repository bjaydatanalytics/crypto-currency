'use client'

import { useCallback, useEffect, useState } from 'react'
import { Receipt } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { SkeletonRows } from '@/components/ui/skeleton'
import {
  listMyTransactions,
  type Remark,
  type TransactionHistoryPage,
} from '@/lib/api/transaction-history'
import { cn, formatDate } from '@/lib/utils'

/**
 * A narrow slice of the ledger, pinned to one kind of movement.
 *
 * Used by the Deposits screen. The full history with every filter lives at
 * `/dashboard/transactions`; this is the same data, pre-filtered, so a
 * customer looking at deposits is not handed the whole ledger.
 *
 * Reads the same `/api/transactions` shape as that page. It previously read an
 * older shape — `type`, `usdValue`, `status`, a numeric `amount` — and when
 * that route was rebuilt around ledger remarks this component kept asking for
 * fields the response no longer had. `typeIcon[tx.type]` then resolved to
 * `undefined`, and rendering an undefined component is what threw the page
 * into its error boundary. Both sides now use one type, so the compiler
 * catches the next such change instead of the customer.
 */

const PAGE_SIZE = 8

/** Trims the ledger's full-scale decimals without altering the value. */
function trimZeros(value: string): string {
  const bare = value.startsWith('-') ? value.slice(1) : value
  const trimmed = bare.includes('.') ? bare.replace(/\.?0+$/, '') : bare
  return trimmed || '0'
}

export function TransactionHistory({
  remark,
  title = 'Transaction history',
}: {
  /** Pins the list to one movement type, e.g. `deposit`. */
  remark?: Remark
  title?: string
}) {
  const [result, setResult] = useState<TransactionHistoryPage | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [page, setPage] = useState(1)

  const load = useCallback(async () => {
    try {
      setResult(null)
      setResult(
        await listMyTransactions({ remark: remark ?? 'any', page, pageSize: PAGE_SIZE }),
      )
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load that history.')
      setResult({ items: [], page: 1, pageSize: PAGE_SIZE, total: 0 })
    }
  }, [remark, page])

  useEffect(() => {
    void load()
  }, [load])

  const lastPage = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {result && result.total > 0 && (
          <p className="text-[13px] text-muted">{result.total} total</p>
        )}
      </CardHeader>

      <CardBody>
        {loadError ? (
          <div>
            <p className="text-sm font-medium text-negative">Could not load that history</p>
            <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : result === null ? (
          <SkeletonRows rows={4} />
        ) : result.items.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
            title="Nothing here yet"
            description="Movements appear here once they have been recorded on the ledger."
            className="border-0"
          />
        ) : (
          <>
            <ul className="space-y-3">
              {result.items.map((tx) => (
                <li
                  key={`${tx.id}-${tx.assetId}`}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{tx.remarkLabel}</p>
                    <p className="mt-0.5 text-[13px] text-muted">
                      {formatDate(tx.date, 'datetime')}
                      <span className="mx-1.5">·</span>
                      <span className="num">#{tx.reference}</span>
                    </p>
                  </div>
                  <p
                    className={cn(
                      'num shrink-0 text-sm font-semibold',
                      tx.direction === 'plus' ? 'text-positive' : 'text-negative',
                    )}
                  >
                    {tx.direction === 'plus' ? '+' : '−'}
                    {trimZeros(tx.amount)} {tx.symbol}
                  </p>
                </li>
              ))}
            </ul>

            {lastPage > 1 && (
              <div className="mt-4 flex items-center justify-between gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={result.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <p className="text-[13px] text-muted">
                  Page {result.page} of {lastPage}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={result.page >= lastPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  )
}
