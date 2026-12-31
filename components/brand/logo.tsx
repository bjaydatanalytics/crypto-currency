'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useBrand } from './brand-provider'
import { cn } from '@/lib/utils'

/**
 * The crest alone — gold lion on a shield.
 *
 * Cropped from the supplied artwork by `scripts/build-logo-assets.mjs`, which
 * also knocks the black backdrop out to transparency. Unlike the full lockup
 * this is safe on any background: it is gold throughout, so it holds up on the
 * white admin panel as well as the dark public site.
 *
 * Sized by height with an automatic width. The source is taller than it is
 * wide (224x304), so a square `w-*`/`h-*` pair would squash the shield.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/logo-mark.png"
      alt=""
      width={224}
      height={304}
      loading="eager"
      aria-hidden="true"
      className={cn('h-8 w-auto', className)}
    />
  )
}

interface LogoProps {
  className?: string
  /** Hide the wordmark and show the glyph only (collapsed sidebars). */
  markOnly?: boolean
  href?: string
}

export function Logo({ className, markOnly, href = '/' }: LogoProps) {
  const brand = useBrand()

  return (
    <Link
      href={href}
      aria-label={`${brand.name} home`}
      className={cn(
        'group inline-flex items-center gap-2.5 transition-opacity hover:opacity-90',
        className,
      )}
    >
      {markOnly ? (
        <LogoMark className="h-8 w-auto shrink-0" />
      ) : (
        /**
         * The full lockup, wordmark included — so the brand's own typography
         * is used rather than being approximated in the UI font.
         *
         * Only ever rendered on the dark theme. The "Investment" line is near
         * white in the artwork and all but disappears against a pale surface,
         * which is why the admin panel (`[data-panel]`, a light theme) uses
         * `LogoMark` with its own text instead of this.
         */
        <Image
          src="/logo-lockup.png"
          alt=""
          width={1104}
          height={304}
          loading="eager"
          aria-hidden="true"
          className="h-10 w-auto shrink-0"
        />
      )}
    </Link>
  )
}
