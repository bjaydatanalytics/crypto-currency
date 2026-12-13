'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, History } from 'lucide-react'
import { Button, ButtonLink } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import {
  fetchMyDepositAddresses,
  type UserDepositAddress,
} from '@/lib/api/deposit-addresses'
import { formatMoney } from '@/lib/utils'
import { AddressQr, CopyField } from './deposit-address-panel'

/**
 * Deposit funds.
 *
 * Two steps in one dialog: choose a gateway and state an amount, then read the
 * receiving address for that gateway and copy it.
 *
 * **The gateway list is built from the addresses actually assigned to this
 * customer**, not from the network catalogue. Offering a gateway with no
 * address behind it would end in a form that submits to nothing — or worse, a
 * blank where an address should be, on the one screen where a missing value
 * costs someone their money. An account with no addresses yet is told so.
 *
 * Nothing is written on submit. There is no "intended deposit" table, and
 * inventing a row from a typed amount would put a pending deposit in the
 * customer's history for funds that may never arrive. A deposit becomes real
 * when it is seen on-chain and confirmed; until then the amount here is only
 * used to show them what to send.
 */

/** A gateway is one asset on one network — what the customer picks to pay with. */
interface Gateway {
  key: string
  label: string
  address: UserDepositAddress
}

function gatewaysFrom(
  addresses: UserDepositAddress[],
  symbolFor: (assetId: string) => string,
): Gateway[] {
  return addresses.map((address) => ({
    key: `${address.assetId}:${address.network}`,
    /*
     * Named asset-first ("USDT · Tron (TRC-20)") because sending the right
     * coin on the wrong chain is the single most common way a deposit is
     * lost, and the chain has to be impossible to miss at the moment of
     * choosing.
     */
    label: `${symbolFor(address.assetId)} · ${address.networkLabel}`,
    address,
  }))
}

export function DepositDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [addresses, setAddresses] = useState<UserDepositAddress[] | null>(null)
  const [symbols, setSymbols] = useState<Record<string, string>>({})
  const [loadError, setLoadError] = useState<string | null>(null)

  const [gatewayKey, setGatewayKey] = useState('')
  const [amount, setAmount] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await fetchMyDepositAddresses()
      setAddresses(data.addresses)
      setSymbols(Object.fromEntries(data.assets.map((a) => [a.id, a.symbol])))
      setLoadError(null)
    } catch (cause) {
      setLoadError(
        cause instanceof Error ? cause.message : 'Could not load your deposit gateways.',
      )
      setAddresses([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setGatewayKey('')
    setAmount('')
    setSubmitted(false)
    setAddresses(null)
    void load()
  }, [open, load])

  const gateways = useMemo(
    () => gatewaysFrom(addresses ?? [], (id) => symbols[id] ?? id.toUpperCase()),
    [addresses, symbols],
  )

  const selected = gateways.find((g) => g.key === gatewayKey) ?? null
  const usd = Number(amount)
  const amountValid = Number.isFinite(usd) && usd > 0
  const ready = selected !== null && amountValid

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Deposit Funds"
      description="Add funds using our system's gateway. The deposited amount is credited to your deposit wallet, and you invest from that wallet."
      size="md"
    >
      <div className="space-y-5">
        <div className="flex justify-end">
          <ButtonLink href="/dashboard/transactions?type=deposit" variant="navy" size="sm">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Deposit History
          </ButtonLink>
        </div>

        {/* ---------- Step 2: the address to pay ---------- */}
        {submitted && selected ? (
          <>
            <div className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] p-4">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              <p className="text-[13px] leading-relaxed text-ink/80">
                Send only <strong className="font-semibold">{selected.label}</strong> to this
                address. Funds sent on a different network, or in a different coin, cannot be
                recovered.
              </p>
            </div>

            <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
              <AddressQr value={selected.address.address} />
              <div className="w-full min-w-0 space-y-4">
                <CopyField
                  label={`${selected.label} address`}
                  value={selected.address.address}
                  emphasis
                />
                {selected.address.addressTag && (
                  <CopyField
                    label={selected.address.tagLabel ?? 'Memo / tag'}
                    value={selected.address.addressTag}
                    emphasis
                  />
                )}
              </div>
            </div>

            <dl className="divide-y divide-line rounded-xl border border-line bg-elevate/[0.02] text-sm">
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Amount you entered</dt>
                <dd className="num text-ink">${formatMoney(usd)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Network</dt>
                <dd className="text-ink">{selected.address.networkLabel}</dd>
              </div>
            </dl>

            <p className="text-[13px] leading-relaxed text-muted">
              The amount above is what you told us you intend to send — it is not a record of a
              payment. Your balance updates once the transfer is seen on the network and
              confirmed, whatever amount actually arrives.
            </p>

            <div className="flex justify-end gap-2.5 border-t border-line pt-4">
              <Button variant="navy" onClick={() => setSubmitted(false)}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back
              </Button>
              <Button onClick={onClose}>Done</Button>
            </div>
          </>
        ) : (
          /* ---------- Step 1: gateway and amount ---------- */
          <>
            {loadError ? (
              <p className="rounded-xl border border-negative/30 bg-negative/[0.07] p-4 text-sm leading-relaxed text-negative">
                {loadError}
              </p>
            ) : addresses === null ? (
              <p className="text-sm text-muted">Loading your deposit gateways…</p>
            ) : gateways.length === 0 ? (
              <p className="rounded-xl border border-warn/30 bg-warn/[0.06] p-4 text-sm leading-relaxed text-ink/80">
                No deposit gateway has been assigned to your account yet, so there is nowhere to
                send funds. This is done by an operator — contact{' '}
                <Link href="/dashboard/support" className="font-medium text-accent hover:underline">
                  support
                </Link>{' '}
                and one will be issued to you.
              </p>
            ) : (
              <>
                <Select
                  label="Select Gateway"
                  required
                  value={gatewayKey}
                  onChange={(event) => setGatewayKey(event.target.value)}
                  options={[
                    { value: '', label: 'Select one' },
                    ...gateways.map((g) => ({ value: g.key, label: g.label })),
                  ]}
                />

                <Input
                  label="Amount"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="0.00"
                  suffix="USD"
                  error={
                    amount.trim() !== '' && !amountValid
                      ? 'Enter an amount greater than zero.'
                      : undefined
                  }
                />
              </>
            )}

            <div className="flex justify-end gap-2.5 border-t border-line pt-4">
              <Button variant="navy" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => setSubmitted(true)} disabled={!ready}>
                Submit
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
