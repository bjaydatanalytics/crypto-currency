import type { Metadata } from 'next'
import { AuthLink, AuthShell } from '@/components/auth/auth-shell'
import { ResetPasswordForm } from '@/components/auth/reset-password-form'

/**
 * Where the link in a password reset email lands.
 *
 * The token travels in the query string, so this must not be cached or
 * indexed: `robots` keeps it out of search results, matching the other auth
 * pages, and reading `searchParams` makes the page render per request rather
 * than be served from a prerendered file.
 *
 * Passing the token to a client component does serialise it into the page
 * payload. That is not an extra exposure — it is the same value already in
 * the address bar and the browser history of the same person — but it is a
 * reason this page must never become cacheable or shared.
 */
export const metadata: Metadata = {
  title: 'Set a New Password',
  description: 'Choose a new password for your account.',
  alternates: { canonical: '/reset-password' },
  robots: { index: false, follow: false },
}

/**
 * Read here rather than with `useSearchParams` in the form.
 *
 * Reading it client-side would force the form behind a Suspense boundary and
 * leave the server sending an empty shell — someone on a slow connection, or
 * with a hydration failure, would stare at a blank panel instead of the one
 * form standing between them and their account. Taking the token as a prop
 * means the fields are in the HTML.
 *
 * The cost is that the page is rendered per request instead of prerendered,
 * which is correct for a page whose entire content is keyed on a credential.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const { token } = await searchParams

  // A repeated `?token=` parameter arrives as an array; neither value is
  // trustworthy, so treat it the same as no token at all.
  const resetToken = typeof token === 'string' ? token.trim() : ''

  return (
    <AuthShell
      title="Set a new password"
      description="Choose a new password for your account. You'll be signed out everywhere once it changes."
      footer={
        <>
          Link expired? <AuthLink href="/forgot-password">Request a new one</AuthLink>
        </>
      }
    >
      <ResetPasswordForm token={resetToken} />
    </AuthShell>
  )
}
