import 'server-only'
import { cache } from 'react'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { siteSettings } from '@/db/schema'
import { brand as defaults } from '@/lib/config'

/**
 * Operator-editable branding, read from the database.
 *
 * **Never throws, and never returns a blank name.** Every field falls back to
 * the compiled default in `lib/config.ts` when it is unset, and the whole read
 * falls back if the database cannot be reached. The brand name appears in the
 * page title, the footer and every email; a site that renders its own name as
 * an empty string because of a connection blip is worse than one showing a
 * slightly stale name.
 *
 * Wrapped in React's `cache`, so the many components that need the brand on a
 * single render share one query rather than issuing a dozen.
 */

export interface Brand {
  name: string
  wordmark: string
  tagline: string
  description: string
}

/** The compiled defaults, used until an operator saves something else. */
export const brandDefaults: Brand = {
  name: defaults.name,
  wordmark: defaults.wordmark,
  tagline: defaults.tagline,
  description: defaults.description,
}

export const getBrand = cache(async (): Promise<Brand> => {
  // The mock build has no database and must still render.
  if (!process.env.DATABASE_URL) return brandDefaults

  try {
    const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 1)).limit(1)
    if (!row) return brandDefaults

    return {
      // `|| fallback` rather than `??`: an empty string saved by accident is
      // "unset" for display purposes, not a brand with no name.
      name: row.brandName || brandDefaults.name,
      wordmark: row.brandWordmark || brandDefaults.wordmark,
      tagline: row.brandTagline || brandDefaults.tagline,
      description: row.brandDescription || brandDefaults.description,
    }
  } catch (error) {
    console.error('[site-settings] could not read branding, using defaults:', error)
    return brandDefaults
  }
})

/** Exactly what an operator may change. Anything absent keeps its stored value. */
export interface BrandInput {
  name?: string | null
  wordmark?: string | null
  tagline?: string | null
  description?: string | null
}

/**
 * Saves branding, creating the single settings row on first write.
 *
 * Blank input is stored as NULL rather than an empty string, so clearing a
 * field means "go back to the default" instead of "the brand has no name".
 */
export async function saveBrand(input: BrandInput, actorId: string): Promise<Brand> {
  const normalise = (value: string | null | undefined) =>
    value === undefined ? undefined : (value?.trim() || null)

  const values = {
    brandName: normalise(input.name),
    brandWordmark: normalise(input.wordmark),
    brandTagline: normalise(input.tagline),
    brandDescription: normalise(input.description),
  }

  await db
    .insert(siteSettings)
    .values({ id: 1, ...values, updatedBy: actorId })
    .onConflictDoUpdate({
      target: siteSettings.id,
      set: { ...values, updatedAt: new Date(), updatedBy: actorId },
    })

  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 1)).limit(1)

  return {
    name: row?.brandName || brandDefaults.name,
    wordmark: row?.brandWordmark || brandDefaults.wordmark,
    tagline: row?.brandTagline || brandDefaults.tagline,
    description: row?.brandDescription || brandDefaults.description,
  }
}
