import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { AdminLoginForm } from '@/components/admin/admin-login-form'
import { Logo } from '@/components/brand/logo'
import { getBrand } from '@/lib/server/site-settings'

export const metadata: Metadata = {
  title: 'Admin sign in',
  robots: { index: false, follow: false, nocache: true },
}

/**
 * Admin sign-in.
 *
 * Sits outside `(protected)`, so it is the one page under /admin reachable
 * without a session — gating it would send an unauthenticated operator to a
 * login page that redirects to itself.
 *
 * It posts to the same `/api/auth/login` as the customer form. There is
 * deliberately no separate admin authentication path: a second way to obtain
 * a session is a second thing to keep correct, and the one that gets less
 * attention is the one that ends up weaker.
 *
 * An operator who already has a session is sent straight through, so the
 * form is never shown to somebody who does not need it.
 */
export default async function AdminLoginPage() {
  // Read directly, like `auth-gate` does, so the mock build with no
  // DATABASE_URL still renders this page instead of throwing.
  const brand = await getBrand()

  if (process.env.DATABASE_URL) {
    const { getCurrentSession } = await import('@/lib/server/session')
    const session = await getCurrentSession()

    if (session?.user.role === 'admin') redirect('/admin')
    // A signed-in customer belongs on their own dashboard, not here.
    if (session) redirect('/dashboard')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-base px-5 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <span className="mt-6 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-elevate/[0.03] text-accent">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">
            {brand.name} administration
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Sign in with an operator account to continue.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <AdminLoginForm />
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-muted">
          This area is restricted to platform operators. Customer accounts sign in at{' '}
          <a href="/login" className="text-accent hover:underline">
            /login
          </a>
          .
        </p>
      </div>
    </main>
  )
}
