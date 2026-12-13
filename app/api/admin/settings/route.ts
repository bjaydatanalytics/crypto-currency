import { z } from 'zod'
import { ok, parseBody, withErrorHandling } from '@/lib/server/api'
import { requireAdmin } from '@/lib/server/guard'
import { AuditAction, recordAudit } from '@/lib/server/audit'
import { getBrand, saveBrand } from '@/lib/server/site-settings'
import { getRequestContext } from '@/lib/server/session'

/**
 * Operator-editable branding.
 *
 * Only the four display fields are writable. The site URL, support address
 * and social links stay in `lib/config.ts` — a wrong URL breaks sitemaps and
 * the links inside password-reset emails, which is a different class of
 * mistake from a cosmetic one and should need a deploy.
 *
 * A blank field is stored as NULL, which means "use the compiled default"
 * rather than "the brand has no name".
 */
const brandSchema = z.object({
  name: z.string().trim().max(64).optional(),
  wordmark: z.string().trim().max(64).optional(),
  tagline: z.string().trim().max(160).optional(),
  description: z.string().trim().max(500).optional(),
})

export const GET = withErrorHandling(async () => {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  return ok({ brand: await getBrand() })
})

export const PUT = withErrorHandling(async (request: Request) => {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  const body = await parseBody(request, brandSchema)
  if (!body.success) return body.response

  const brand = await saveBrand(body.data, guard.user.id)

  await recordAudit({
    actorId: guard.user.id,
    actorRole: 'admin',
    action: AuditAction.AdminUpdatedUser,
    targetType: 'site_settings',
    targetId: '1',
    metadata: { change: 'brand', ...body.data },
    context: await getRequestContext(),
  })

  return ok({
    brand,
    message: 'Branding saved. It applies across the site on the next page load.',
  })
})
