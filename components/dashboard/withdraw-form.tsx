'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Plus } from 'lucide-react'
import { Button, ButtonLink } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { CASH_ASSET_ID } from '@/lib/cash'
import { listQuotes } from '@/lib/api/markets'
import { listBalances } from '@/lib/api/wallet'
import {
  listWithdrawalAddresses,
  requestWithdrawal,
  type WithdrawalAddress,
} from '@/lib/api/withdrawals'
import { networkLabel, truncateAddress } from '@/lib/deposit-networks'
import { formatMoney } from '@/lib/utils'
import { AddPayoutAddressDialog } from './add-payout-address'

/**
 * Requesting a withdrawal.
 *
 * **The amount is dollars, and dollars are what leaves the balance.** The
 * payout address is a crypto address on a crypto network, because that is how
 * the money physically reaches the customer — but which coin it is settled in
 * is the operator's problem, not a conversion applied to the customer's
 * balance. Entering $100 debits $100.
 *
 * Three things the design did not show but the endpoint requires, and which
 * are therefore here:
 *
 * - **A destination.** Payouts go only to addresses allow-listed in advance.
 *   There is no free-text address field anywhere in this flow; a withdrawal
 *   screen that accepts a pasted address is how a hijacked session empties an
 *   account.
 * - **An idempotency key**, so a double-click cannot pay out twice.
 */

/** An asset a payout address can be held on. Never a balance. */
interface PayoutAsset {
  assetId: string
  symbol: string
}

export function WithdrawForm() {
  const { toast } = useToast()

  /** Available dollars, as a decimal string. Never parsed for a balance check. */
  const [available, setAvailable] = useState<string | null>(null)
  const [payoutAssets, setPayoutAssets] = useState<PayoutAsset[]>([])
  const [addresses, setAddresses] = useState<WithdrawalAddress[]>([])
  const [pending, setPending] = useState<WithdrawalAddress[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [addressId, setAddressId] = useState('')
  const [usd, setUsd] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [addOpen, setAddOpen] = useState(false)

  const load = useCallback(async () => {
    let active = true

    await Promise.all([listBalances(), listQuotes(), listWithdrawalAddresses()])
      .then(([balances, quotes, saved]) => {
        if (!active) return
        const cash = balances.data.find((wallet) => wallet.assetId === CASH_ASSET_ID)
        setAvailable(cash ? String(cash.available) : '0')
        /*
         * Quotes, not balances, because a payout address belongs to a coin on
         * a chain and the customer holds no coins. This list only populates
         * the "add an address" dialog.
         */
        setPayoutAssets(
          quotes.data
            .filter((quote) => quote.assetId !== CASH_ASSET_ID)
            .map((quote) => ({ assetId: quote.assetId, symbol: quote.symbol })),
        )
        setAddresses(saved.addresses)
        setPending(saved.pending)
      })
      .catch((cause) => {
        if (!active) return
        setLoadError(
          cause instanceof Error ? cause.message : 'Could not load your withdrawal options.',
        )
      })
      .finally(() => active && setLoading(false))

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const destination = useMemo(
    () => addresses.find((entry) => entry.id === addressId) ?? null,
    [addresses, addressId],
  )

  const availableUsd = available === null ? null : Number(available)

  const usdAmount = Number(usd)
  /* Cents only — a payout cannot settle a fraction of one. */
  const centsValid = usd.trim() === '' || /^\d+(\.\d{1,2})?$/.test(usd.trim())
  const valid = Number.isFinite(usdAmount) && usdAmount > 0 && centsValid
  const overBalance = valid && availableUsd !== null && usdAmount > availableUsd

  function amountError(): string | undefined {
    if (usd.trim() !== '' && !centsValid) {
      return 'Dollars and cents only — at most two decimal places.'
    }
    if (!valid) return undefined
    if (overBalance) return 'More than your available balance.'
    return undefined
  }

  const ready = destination !== null && valid && !overBalance && !busy

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready || !destination) return

    setBusy(true)
    setError(null)

    try {
      const result = await requestWithdrawal({
        // Dollars leave the balance; `destination` is where they are sent.
        assetId: CASH_ASSET_ID,
        amount: usd.trim(),
        addressId: destination.id,
        idempotencyKey: key,
      })
      toast({ tone: 'success', title: 'Withdrawal requested', description: result.message })
      setUsd('')
      // A new key: the next request is a different request.
      setKey(crypto.randomUUID())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request that withdrawal.')
    } finally {
      setBusy(false)
    }
  }

  /* ---------------------------------------------------------------- */

  if (loading) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-muted">Loading your withdrawal options…</p>
        </CardBody>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="border-warn/30 bg-warn/[0.06]">
        <CardBody>
          <p className="text-sm font-medium text-warn">Withdrawals are not available to you yet</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/80">{loadError}</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            This usually means no payout address has been issued to your account yet.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add payout address
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </CardBody>

        <AddPayoutAddressDialog
          open={addOpen}
          assets={payoutAssets}
          onClose={() => setAddOpen(false)}
          onSaved={() => void load()}
        />
      </Card>
    )
  }

  return (
    <Card>
      <CardBody>
        <form onSubmit={submit} className="space-y-5">
          <Select
            label="Method"
            required
            value={addressId}
            onChange={(event) => setAddressId(event.target.value)}
            options={[
              { value: '', label: 'Select Gateway' },
              ...addresses.map((entry) => ({
                value: entry.id,
                label: `${entry.assetId.toUpperCase()} · ${networkLabel(entry.network)} · ${
                  entry.label ?? truncateAddress(entry.address)
                }`,
              })),
            ]}
            hint={
              addresses.length === 0
                ? 'You have no saved payout address yet.'
                : 'Funds go only to an address you saved in advance.'
            }
          />

          {addresses.length === 0 && (
            <p className="rounded-xl border border-line bg-elevate/[0.02] p-4 text-sm leading-relaxed text-muted">
              Add a payout address before withdrawing.{' '}
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="font-medium text-accent hover:underline"
              >
                Add one now
              </button>
              {pending.length > 0 && (
                <>
                  {' '}
                  You have {pending.length} address
                  {pending.length === 1 ? '' : 'es'} still in the cooling-off window — a newly
                  added address cannot be withdrawn to immediately.
                </>
              )}
            </p>
          )}

          <Input
            label="Amount"
            required
            value={usd}
            onChange={(event) => setUsd(event.target.value)}
            inputMode="decimal"
            placeholder="0.00"
            suffix="USD"
            error={amountError()}
            hint={
              availableUsd !== null ? `$${formatMoney(availableUsd)} available` : undefined
            }
          />

          {valid && !overBalance && destination && (
            <dl className="divide-y divide-line rounded-xl border border-line bg-elevate/[0.02]">
              <div className="flex items-baseline justify-between gap-3 p-3.5">
                <dt className="text-sm text-muted">Debited from your balance</dt>
                <dd className="num text-sm text-ink">${formatMoney(usdAmount)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3.5">
                <dt className="text-sm text-muted">Paid out as</dt>
                <dd className="num text-sm text-ink">
                  {destination.assetId.toUpperCase()} · {networkLabel(destination.network)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3.5">
                <dt className="text-sm text-muted">To</dt>
                <dd className="num text-sm text-ink">{truncateAddress(destination.address)}</dd>
              </div>
            </dl>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
            >
              {error}
            </p>
          )}

          <Button type="submit" fullWidth loading={busy} disabled={!ready}>
            Submit
          </Button>

          <p className="text-center text-xs leading-relaxed text-muted">
            Your funds are locked as soon as you submit, before any approval. A payout is
            released only after review by an operator.
          </p>
        </form>

        {/* Always reachable: adding a destination is the one thing that
            unblocks a customer who cannot withdraw. */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-[13px] text-muted">
            {addresses.length} saved
            {pending.length > 0 && `, ${pending.length} in cooling-off`}
          </p>
          <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add payout address
          </Button>
        </div>
      </CardBody>

      <AddPayoutAddressDialog
        open={addOpen}
        assets={payoutAssets}
        onClose={() => setAddOpen(false)}
        onSaved={() => void load()}
      />
    </Card>
  )
}

export function WithdrawHistoryLink() {
  return (
    <ButtonLink href="/dashboard/transactions" variant="navy" size="sm">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
      Withdraw History
    </ButtonLink>
  )
}
