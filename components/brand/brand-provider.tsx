'use client'

import { createContext, useContext } from 'react'
import { brand as defaults } from '@/lib/config'

/**
 * The operator's branding, available to client components.
 *
 * `Logo` and the admin shell render inside client trees, so they cannot read
 * the database themselves. The root layout reads it once on the server and
 * seeds it here, which keeps a single query per render and avoids every logo
 * fetching its own name.
 *
 * The default value is the compiled config rather than nulls, so a component
 * rendered outside the provider — a test, a storybook, a stray island — shows
 * the real brand instead of blanks.
 */

export interface Brand {
  name: string
  wordmark: string
  tagline: string
  description: string
}

const BrandContext = createContext<Brand>({
  name: defaults.name,
  wordmark: defaults.wordmark,
  tagline: defaults.tagline,
  description: defaults.description,
})

export function BrandProvider({ value, children }: { value: Brand; children: React.ReactNode }) {
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>
}

export function useBrand(): Brand {
  return useContext(BrandContext)
}
