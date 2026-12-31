'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useToast } from '@/components/ui/toast'
import { creditInterest, type AdminUserRecord } from '@/lib/api/admin'

/**
 * Credits interest to one customer.
 *
 * The amount is paid out of the platform treasury, so the server refuses it
 * when the treasury is short. That refusal arrives as an ordinary error and is
 * shown verbatim — it names the shortfall and the next action, which is more
 * use to an operator than "could not credit".
 */

interface CreditInterestDialogProps {
  user: AdminUserRecord | null
  onClose: () => void
  /** Called after a successful credit, so the list can refresh. */
  onCredited: () => void
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

export function CreditInterestDialog({ user, onClose, onCredited }: CreditInterestDialogProps) {
  const { toast } = useToast()

  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /**
   * One key per opening of the dialog, not per submit.
   *
   * It is what stops a double-click, or a retry after a request that timed out
   * but actually landed, from paying the customer twice. Regenerating it on
   * each attempt would defeat that entirely — the server would see two
   * unrelated credits and post both.
   */
  const [idempotencyKey, setIdempotencyKey] = useState('')

  useEffect(() => {
    if (!user) return

    setAmount('')
    setReason('')
    setError(null)
    setIdempotencyKey(crypto.randomUUID())
  }, [user])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!user || submitting) return

    setSubmitting(true)
    setError(null)

    try {
      const result = await creditInterest(user.id, {
        amount: amount.trim(),
        reason: reason.trim(),
        idempotencyKey,
      })

      toast({
        tone: 'success',
        title: `$${result.amount} credited`,
        description: `${user.name} has been notified. Treasury now holds $${result.treasuryBalance}.`,
      })

      onCredited()
      onClose()
    } catch (cause) {
      /*
       * Shown in the dialog rather than as a toast, and the dialog stays open
       * with the figures intact. A short treasury is a correctable problem,
       * and making the operator retype the amount after reading the error is
       * how the wrong amount gets entered the second time.
       */
      setError(errorMessage(cause, 'Could not credit that. Try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={user !== null}
      onClose={onClose}
      title="Credit interest"
      description={
        user
          ? `Paid to ${user.name} (${user.email}) from the platform treasury, and spendable immediately.`
          : undefined
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            form="credit-interest-form"
            type="submit"
            loading={submitting}
            disabled={amount.trim() === '' || reason.trim().length < 4}
          >
            Credit interest
          </Button>
        </div>
      }
    >
      <form id="credit-interest-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Amount"
          name="amount"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="250.00"
          inputMode="decimal"
          autoComplete="off"
          suffix={<span className="text-xs text-muted">USD</span>}
          hint="Dollars, to at most two decimal places."
        />

        <Input
          label="Reason"
          name="reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Goodwill payment for the delayed March maturity"
          maxLength={200}
          autoComplete="off"
          hint="Shown to the customer and kept in the audit log. Nothing else explains this payment."
        />

        {error && (
          <p role="alert" className="text-sm leading-relaxed text-negative">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
