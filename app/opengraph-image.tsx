import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import { brand as siteConfig } from '@/lib/config'

/**
 * Open Graph / Twitter card image.
 *
 * The root metadata declares `summary_large_image`, so without this file every
 * shared link renders as a blank card. Generated at build time so it tracks the
 * brand config rather than needing a designer round-trip on every rename.
 */

/* A module constant, so it cannot read the database. Keeps the compiled
   default — alt text is the one place a stale name costs nothing. */
export const alt = `${siteConfig.name} — ${siteConfig.tagline}`
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/**
 * The full lockup, inlined as a data URI — the build has no server to fetch
 * `/logo-lockup.png` from. Safe here because the card is near black; the
 * "Investment" line of the artwork is too pale to use on a light surface.
 */
const lockup = `data:image/png;base64,${readFileSync(
  join(process.cwd(), 'public', 'logo-lockup.png'),
).toString('base64')}`

/**
 * No longer reads the database.
 *
 * The brand name used to be drawn as text here, so it had to come from
 * `site_settings`. The lockup artwork carries the wordmark itself, which means
 * renaming the brand at /admin/settings no longer changes this card — new
 * artwork does, via `scripts/build-logo-assets.mjs`.
 */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#050505',
          padding: 72,
          // Matches the lime bloom used behind the hero.
          backgroundImage:
            'radial-gradient(1000px 500px at 75% 0%, rgba(184,255,0,0.16), transparent 70%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          {/* The lockup carries the wordmark, so no text is drawn beside it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lockup} alt="" height={72} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              fontSize: 66,
              fontWeight: 600,
              color: '#FFFFFF',
              lineHeight: 1.1,
              letterSpacing: -1.5,
              maxWidth: 940,
              display: 'flex',
              flexWrap: 'wrap',
            }}
          >
            Build your future with&nbsp;
            <span style={{ color: '#B8FF00' }}>smarter digital asset</span>
            &nbsp;investing
          </div>
          <div style={{ fontSize: 26, color: '#8C9188', marginTop: 26, maxWidth: 860 }}>
            Market data, portfolio tools and digital asset services in one platform.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            fontSize: 19,
            color: '#8C9188',
            borderTop: '1px solid rgba(255,255,255,0.10)',
            paddingTop: 26,
          }}
        >
        </div>
      </div>
    ),
    size,
  )
}
