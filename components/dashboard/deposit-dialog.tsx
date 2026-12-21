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
import { submitDepositRequest } from '@/lib/api/deposit-requests'
import { useToast } from '@/components/ui/toast'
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
 * **The amount is dollars, and dollars are what gets credited.** The gateway
 * says where to send the money, not what the balance is held in: a customer
 * who deposits $250 through a USDT address has $250, and that figure never
 * moves with the market. Nothing on this screen converts anything.
 *
 * Submit shows the address; **Done raises a deposit request**. The two are
 * deliberately separate presses: the first is "show me where to send it", the
 * second is the customer stating they have sent it. Only the second writes a
 * row, so an abandoned dialog leaves nothing pending behind it.
 *
 * That row credits nothing by itself. It sits in the operator's queue at
 * `/admin/deposits` until somebody approves it.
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
  const { toast } = useToast()
  const [addresses, setAddresses] = useState<UserDepositAddress[] | null>(null)
  const [symbols, setSymbols] = useState<Record<string, string>>({})
  const [loadError, setLoadError] = useState<string | null>(null)

  const [gatewayKey, setGatewayKey] = useState('')
  const [amount, setAmount] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [txHash, setTxHash] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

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
    setTxHash('')
    setSendError(null)
    setAddresses(null)
    void load()
  }, [open, load])

  const gateways = useMemo(
    () => gatewaysFrom(addresses ?? [], (id) => symbols[id] ?? id.toUpperCase()),
    [addresses, symbols],
  )

  const selected = gateways.find((g) => g.key === gatewayKey) ?? null

  const usd = Number(amount)
  /*
   * Two decimal places, enforced here as well as server-side. A balance
   * carrying fractions of a cent can never be withdrawn down to zero, and the
   * place to refuse that is before somebody has sent the money.
   */
  const centsValid = amount.trim() === '' || /^\d+(\.\d{1,2})?$/.test(amount.trim())
  const amountValid = Number.isFinite(usd) && usd > 0 && centsValid
  const ready = selected !== null && amountValid

  /**
   * Records the deposit as a request awaiting approval.
   *
   * Pressing Done is the customer saying they have sent the funds. It credits
   * nothing on its own — the row lands in the operator's review queue, and the
   * balance moves only when somebody approves it.
   */
  async function send() {
    if (!selected || !ready) return
    setSending(true)
    setSendError(null)

    try {
      const result = await submitDepositRequest({
        assetId: selected.address.assetId,
        network: selected.address.network,
        amount: amount.trim(),
        txHash: txHash.trim() || undefined,
      })
      toast({
        tone: 'success',
        title: `Deposit submitted — reference #${result.reference}`,
        description:
          'An operator will review it shortly. You will be notified when it is approved.',
      })
      onClose()
    } catch (cause) {
      setSendError(
        cause instanceof Error ? cause.message : 'Could not submit that deposit request.',
      )
    } finally {
      setSending(false)
    }
  }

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
                <dt className="text-muted">Will be credited</dt>
                <dd className="num text-ink">${formatMoney(usd)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Network</dt>
                <dd className="text-ink">{selected.address.networkLabel}</dd>
              </div>
            </dl>

            <p className="text-[13px] leading-relaxed text-muted">
              Send ${formatMoney(usd)} worth of {selected.label} to that address, then press
              Done. Your request goes to an operator for approval, and{' '}
              <strong className="font-semibold text-ink/80">${formatMoney(usd)}</strong> is
              credited to your balance once they approve it — not a converted amount.
            </p>

            <Input
              label="Transaction hash"
              value={txHash}
              onChange={(event) => setTxHash(event.target.value)}
              placeholder="Optional"
              spellCheck={false}
              autoComplete="off"
              hint="If your wallet gave you one, adding it helps us find your transfer faster."
            />

            {sendError && (
              <p
                role="alert"
                className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
              >
                {sendError}
              </p>
            )}

            <div className="flex justify-end gap-2.5 border-t border-line pt-4">
              <Button variant="navy" onClick={() => setSubmitted(false)} disabled={sending}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back
              </Button>
              <Button onClick={send} loading={sending}>
                Done — I have sent it
              </Button>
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
                  label="Pay with"
                  required
                  hint="Where you send the funds. Your balance is held in dollars either way."
                  value={gatewayKey}
                  onChange={(event) => setGatewayKey(event.target.value)}
                  options={[
                    { value: '', label: 'Select one' },
                    ...gateways.map((g) => ({ value: g.key, label: g.label })),
                  ]}
                />

                <Input
                  label="Amount to deposit"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="0.00"
                  suffix="USD"
                  hint="Credited to your balance in dollars, exactly as entered."
                  error={
                    amount.trim() !== '' && !amountValid
                      ? centsValid
                        ? 'Enter an amount greater than zero.'
                        : 'Dollars and cents only — at most two decimal places.'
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
