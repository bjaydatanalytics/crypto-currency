import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin · Premier Pioneer' },
  // Admin scaffolding must never be indexed.
  robots: { index: false, follow: false, nocache: true },
}

/**
 * Shared metadata for everything under /admin.
 *
 * Deliberately carries no gate. The sign-in page lives at /admin/login and
 * has to be reachable without a session — gating here would have sent an
 * unauthenticated visitor to a login page that redirected them back to
 * itself. The gate sits one level down, in `(protected)/layout.tsx`, which
 * wraps every admin page except the login.
 */
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children
}
