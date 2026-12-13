'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input, PasswordInput } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { login } from '@/lib/api/auth'

/**
 * Operator sign-in.
 *
 * Uses the same `/api/auth/login` as the customer form — one authentication
 * path, one set of rate limits and lockouts. The only difference is where a
 * successful sign-in lands.
 *
 * **The role is not checked here.** A client cannot be trusted to decide who
 * is an operator, so this only reports what the server said and navigates to
 * /admin; `gateAdmin` on that route does the real check against the database
 * and sends a non-admin to their own dashboard. If this form ever appears to
 * grant access, the gate is what actually granted it.
 */
export function AdminLoginForm() {
  const { toast } = useToast()
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')

    if (!email || !password) {
      setNotice('Enter your email address and password.')
      return
    }

    setSubmitting(true)
    setNotice(null)

    try {
      const { data } = await login({ email, password })

      if (data.authenticated) {
        toast({ tone: 'success', title: 'Signed in', description: 'Opening the admin panel.' })
        /*
         * A full navigation rather than a client route change, so the new
         * session cookie is present when the server re-runs `gateAdmin`.
         * `submitting` stays true: the redirect is in flight, and
         * re-enabling the button would invite a second sign-in.
         */
        window.location.assign('/admin')
        return
      }

      setSubmitting(false)
      setNotice(data.message ?? 'Could not sign in.')
    } catch (error) {
      setSubmitting(false)
      const message =
        error instanceof Error ? error.message : 'Could not sign in. Please try again.'
      setNotice(message)
      toast({ tone: 'warn', title: 'Sign-in failed', description: message })
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <Input
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        placeholder="operator@example.com"
        required
      />

      <PasswordInput label="Password" name="password" autoComplete="current-password" required />

      {notice && (
        <p
          role="alert"
          className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
        >
          {notice}
        </p>
      )}

      <Button type="submit" fullWidth loading={submitting}>
        Sign in to admin
      </Button>
    </form>
  )
}
