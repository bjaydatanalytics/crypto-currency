'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { KeyRound, Lock } from 'lucide-react'
import { AuthLink } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resetPassword } from '@/lib/api/auth'

/**
 * Sets a new password from the token in the emailed link.
 *
 * The token is read from the query string by the page and handed down as a
 * prop. It is deliberately not put in an input, even a hidden one: a visible
 * field invites it into a screenshot or a support chat, and a hidden field
 * would additionally be submitted by any other form handler that came along.
 */

/** Matches `passwordSchema` on the server, which is the authority. */
const MIN_PASSWORD_LENGTH = 10

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter()

  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  /**
   * A missing token is its own screen, not an error on a form.
   *
   * Someone who opened `/reset-password` directly, or whose mail client
   * mangled the link, cannot fix anything by typing a password. The only
   * useful thing to offer is a fresh link.
   */
  if (!token) {
    return (
      <div className="space-y-4">
        <p
          role="alert"
          className="rounded-lg border border-warn/25 bg-warn/[0.07] p-3.5 text-sm leading-relaxed text-ink/80"
        >
          This link is missing its reset code. Reset links can only be opened from the email we
          sent, and they expire — if yours is old, request a new one.
        </p>
        <Button size="lg" fullWidth onClick={() => router.push('/forgot-password')}>
          Request a new link
        </Button>
      </div>
    )
  }

  if (done) {
    return (
      <div className="space-y-4">
        <p
          role="status"
          className="rounded-lg border border-positive/25 bg-positive/[0.07] p-3.5 text-sm leading-relaxed text-ink/80"
        >
          Your password has been changed, and you have been signed out everywhere as a precaution.
          Sign in with your new password.
        </p>
        <Button size="lg" fullWidth onClick={() => router.push('/login')}>
          Go to login
        </Button>
      </div>
    )
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }

    /*
     * Checked here as well as by the second field's own state, because a
     * mistyped confirmation is the one error the server cannot catch: it only
     * ever receives one password, and would happily set the typo.
     */
    if (password !== confirmation) {
      setFieldError('Those passwords do not match.')
      return
    }

    setFieldError(undefined)
    setFormError(null)
    setSubmitting(true)

    try {
      await resetPassword(token, password)
      setDone(true)
    } catch (cause) {
      /*
       * The server's message is shown as-is. It distinguishes an expired or
       * already-used token from a password it rejected, and those need
       * different things from the person reading them.
       */
      setFormError(errorMessage(cause, 'That did not work. Request a new reset link and try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <Input
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        icon={<Lock className="h-4 w-4" />}
        error={fieldError}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        required
      />

      <Input
        label="Confirm new password"
        name="confirmation"
        type="password"
        autoComplete="new-password"
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        icon={<KeyRound className="h-4 w-4" />}
        required
      />

      <Button type="submit" size="lg" fullWidth loading={submitting}>
        Set new password
      </Button>

      {formError && (
        <p
          role="alert"
          className="rounded-lg border border-negative/25 bg-negative/[0.07] p-3.5 text-xs leading-relaxed text-ink/80"
        >
          {formError} <AuthLink href="/forgot-password">Request a new link</AuthLink>
        </p>
      )}
    </form>
  )
}
