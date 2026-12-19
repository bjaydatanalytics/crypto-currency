'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Inbox, ShieldAlert, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { SkeletonRows } from '@/components/ui/skeleton'
import {
  MobileCard,
  MobileCardList,
  MobileRow,
  Table,
  TableWrap,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '@/components/ui/table'
import { useToast } from '@/components/ui/toast'
import {
  decideDepositRequest,
  listDepositRequests,
  type PendingDepositRequest,
} from '@/lib/api/deposit-requests'
import { truncateAddress } from '@/lib/deposit-networks'
import { formatDate } from '@/lib/utils'

/**
 * Customer deposit claims awaiting approval.
 *
 * Distinct from the queue below it, and the distinction is the whole point. A
 * row here is a customer saying "I have sent this" — nobody has checked. The
 * platform did not observe the transfer, and the amount shown is whatever the
 * customer typed.
 *
 * **Approve credits that amount with no verification.** It becomes spendable
 * balance immediately: investable, withdrawable, and counted toward referral
 * commission. The only control is that a person has to press it, so this
 * screen's job is to make the operator see what they are about to credit and
 * from whom — hence the amount in full, the customer named, and the warning
 * repeated in the confirmation dialog rather than only here.
 */

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

/* ------------------------------------------------------------------ */
/* Approve                                                             */
/* ------------------------------------------------------------------ */

function ApproveDialog({
  request,
  onClose,
  onDone,
}: {
  request: PendingDepositRequest | null
  onClose: () => void
  onDone: () => void
}) {
  const { toast } = useToast()
  const [txHash, setTxHash] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setTxHash(request?.txHash ?? '')
    setError(null)
  }, [request])

  async function submit() {
    if (!request) return
    setBusy(true)
    setError(null)

    try {
      const result = await decideDepositRequest({
        action: 'approve',
        id: request.id,
        txHash: txHash.trim() || undefined,
      })
      toast({ tone: 'success', title: 'Deposit credited', description: result.message })
      onDone()
      onClose()
    } catch (cause) {
      setError(errorMessage(cause, 'Could not approve that request.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title="Approve and credit"
      description="Credits the amount the customer stated. Nothing is checked against the chain."
      size="md"
    >
      {request && (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] p-4">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-ink/80">
              <strong className="font-semibold">
                {request.amount} {request.symbol}
              </strong>{' '}
              becomes real spendable balance the moment you press this — withdrawable
              immediately, and counted toward referral commission. No transfer has been verified.
              Satisfy yourself the funds arrived before continuing.
            </p>
          </div>

          <dl className="divide-y divide-line rounded-xl border border-line">
            {[
              ['Reference', `#${request.reference}`],
              ['Customer', `${request.userName} · ${request.userEmail}`],
              ['Claimed', `${request.amount} ${request.symbol}`],
              ['Sent to', request.address],
              ['Network', request.network],
              ['Submitted', formatDate(request.detectedAt)],
              ...(request.customerNote ? [['Their note', request.customerNote]] : []),
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-1 p-3.5 sm:flex-row sm:gap-4">
                <dt className="shrink-0 text-xs uppercase tracking-wider text-muted sm:w-28">
                  {label}
                </dt>
                <dd className="num min-w-0 break-all text-sm text-ink">{value}</dd>
              </div>
            ))}
          </dl>

          <Input
            label="Transaction hash (optional)"
            value={txHash}
            onChange={(event) => setTxHash(event.target.value)}
            placeholder="0x… or the chain's own format"
            spellCheck={false}
            autoComplete="off"
            hint="If you looked the transfer up, record it here — it is the only evidence this deposit will carry."
          />

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-xs leading-relaxed text-negative"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col gap-3 sm:flex-row-reverse">
            <Button onClick={submit} loading={busy} className="sm:flex-1">
              <Check className="h-4 w-4" aria-hidden="true" />
              Credit {request.amount} {request.symbol}
            </Button>
            <Button variant="secondary" onClick={onClose} className="sm:flex-1">
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Reject                                                              */
/* ------------------------------------------------------------------ */

function RejectRequestDialog({
  request,
  onClose,
  onDone,
}: {
  request: PendingDepositRequest | null
  onClose: () => void
  onDone: () => void
}) {
  const { toast } = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setReason('')
    setError(null)
  }, [request])

  async function submit() {
    if (!request) return
    setBusy(true)
    setError(null)

    try {
      const result = await decideDepositRequest({
        action: 'reject',
        id: request.id,
        reason: reason.trim(),
      })
      toast({ tone: 'success', title: 'Request rejected', description: result.message })
      onDone()
      onClose()
    } catch (cause) {
      setError(errorMessage(cause, 'Could not reject that request.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title="Reject this request"
      description="No balance changes. The customer is told, and is shown your reason."
      size="md"
    >
      <div className="space-y-5">
        <Textarea
          label="Reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={3}
          placeholder="No transfer found at that address, amount does not match, duplicate of an earlier request…"
          hint="Write it for the customer — they are sent this verbatim."
        />

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-xs leading-relaxed text-negative"
          >
            {error}
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <Button
            variant="danger"
            onClick={submit}
            loading={busy}
            disabled={reason.trim().length < 4}
            className="sm:flex-1"
          >
            Reject request
          </Button>
          <Button variant="secondary" onClick={onClose} className="sm:flex-1">
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Queue                                                               */
/* ------------------------------------------------------------------ */

export function DepositRequestQueue() {
  const [requests, setRequests] = useState<PendingDepositRequest[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [approving, setApproving] = useState<PendingDepositRequest | null>(null)
  const [rejecting, setRejecting] = useState<PendingDepositRequest | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await listDepositRequests()
      setRequests(response.requests)
      setLoadError(null)
    } catch (cause) {
      setLoadError(errorMessage(cause, 'Could not load deposit requests.'))
      setRequests([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (loadError) {
    return (
      <Card className="border-negative/30 bg-negative/[0.05]">
        <CardBody className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-negative" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-negative">Could not load deposit requests</p>
            <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
          </div>
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-col items-start gap-2 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Awaiting approval</CardTitle>
            <p className="mt-1 text-xs text-muted">
              Customers who pressed Done after a deposit. Nothing here has been verified —
              approving credits the amount they stated.
            </p>
          </div>
          {requests && requests.length > 0 && (
            <Badge tone="warn" className="sm:ml-auto">
              {requests.length} to review
            </Badge>
          )}
        </CardHeader>

        <CardBody className="p-4 sm:p-0">
          {!requests ? (
            <div className="p-1 sm:p-5">
              <SkeletonRows rows={3} />
            </div>
          ) : requests.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-5 w-5" />}
              title="Nothing awaiting approval"
              description="Customer deposit requests appear here as soon as they are submitted."
              className="border-0"
            />
          ) : (
            <>
              <TableWrap className="hidden lg:block">
                <Table className="min-w-[940px]">
                  <Thead>
                    <Tr>
                      <Th>Submitted</Th>
                      <Th>Reference</Th>
                      <Th>Customer</Th>
                      <Th numeric>Claimed</Th>
                      <Th>Network</Th>
                      <Th>Transaction</Th>
                      <Th numeric>Actions</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {requests.map((row) => (
                      <Tr key={row.id}>
                        <Td className="text-muted">{formatDate(row.detectedAt)}</Td>
                        <Td className="num text-muted">#{row.reference}</Td>
                        <Td>
                          <span className="text-ink">{row.userName}</span>
                          <span className="block text-xs text-muted">{row.userEmail}</span>
                        </Td>
                        <Td numeric className="num text-ink">
                          {row.amount} {row.symbol}
                        </Td>
                        <Td className="text-muted">{row.network}</Td>
                        <Td>
                          <span className="num text-muted" title={row.txHash ?? undefined}>
                            {row.txHash ? truncateAddress(row.txHash, 6) : 'not given'}
                          </span>
                        </Td>
                        <Td numeric>
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setApproving(row)}>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setRejecting(row)}>
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </TableWrap>

              <MobileCardList className="lg:hidden">
                {requests.map((row) => (
                  <MobileCard key={row.id}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="num text-sm font-medium text-ink">
                        {row.amount} {row.symbol}
                      </p>
                      <Badge tone="warn">unverified</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {row.userName} · {row.userEmail}
                    </p>
                    <div className="mt-3 divide-y divide-line border-t border-line pt-1">
                      <MobileRow label="Reference" value={`#${row.reference}`} />
                      <MobileRow label="Network" value={row.network} />
                      <MobileRow
                        label="Transaction"
                        value={
                          <span className="num">
                            {row.txHash ? truncateAddress(row.txHash, 5) : 'not given'}
                          </span>
                        }
                      />
                      <MobileRow label="Submitted" value={formatDate(row.detectedAt)} />
                    </div>
                    {row.customerNote && (
                      <p className="mt-3 rounded-lg border border-line bg-elevate/[0.03] p-3 text-xs leading-relaxed text-ink/75">
                        {row.customerNote}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setApproving(row)}>
                        Approve and credit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRejecting(row)}>
                        Reject
                      </Button>
                    </div>
                  </MobileCard>
                ))}
              </MobileCardList>
            </>
          )}
        </CardBody>
      </Card>

      <ApproveDialog request={approving} onClose={() => setApproving(null)} onDone={load} />
      <RejectRequestDialog request={rejecting} onClose={() => setRejecting(null)} onDone={load} />
    </div>
  )
}
