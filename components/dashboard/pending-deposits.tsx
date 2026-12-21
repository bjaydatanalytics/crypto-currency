'use client'

import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card'
import {
  fetchMyDepositRequests,
  type MyDepositRequest,
} from '@/lib/api/deposit-requests'
import { formatDate, formatWithUnit } from '@/lib/utils'

/**
 * Deposit requests the customer has raised that nobody has decided yet.
 *
 * These exist nowhere else on the page. Transaction history reads the ledger,
 * and a request posts no ledger entry until it is approved — so without this
 * card somebody who pressed Done would be told their request was received and
 * then find no trace of it anywhere, which is exactly the moment people start
 * sending the money a second time.
 *
 * It renders nothing when there are none, rather than an empty state. On a
 * page that already carries the address panel and the history table, a
 * permanent "no pending requests" box is noise.
 */
export function PendingDeposits() {
  const [requests, setRequests] = useState<MyDepositRequest[]>([])

  useEffect(() => {
    let active = true

    fetchMyDepositRequests()
      .then((data) => {
        if (active) setRequests(data.requests)
      })
      .catch(() => {
        // Quiet: the history table below is the authoritative record.
      })

    return () => {
      active = false
    }
  }, [])

  if (requests.length === 0) return null

  return (
    <Card className="border-warn/25 bg-warn/[0.04]">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-warn" aria-hidden="true" />
          Awaiting approval
        </CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        <p className="text-sm leading-relaxed text-ink/75">
          You have told us these are on their way. An operator reviews each one — your balance
          updates when they approve it, and you will be notified either way. Please do not send
          again in the meantime.
        </p>

        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {requests.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3.5"
            >
              <div className="min-w-0">
                <p className="num text-sm font-medium text-ink">
                  {formatWithUnit(item.amount, item.symbol)}
                </p>
                <p className="text-xs text-muted">
                  Reference #{item.reference} · submitted {formatDate(item.detectedAt)}
                </p>
              </div>
              <Badge tone="warn">Pending review</Badge>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}
