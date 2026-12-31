import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'

/**
 * Favicon, generated at build time from the brand mark.
 *
 * Reads the same `public/logo-mark.png` that `components/brand/logo.tsx`
 * renders, so the tab icon cannot drift from the logo on the page.
 *
 * Inlined as a data URI rather than referenced by URL: this runs during the
 * build, when there is no server to fetch `/logo-mark.png` from.
 */

export const size = { width: 32, height: 32 }
export const contentType = 'image/png'

const mark = `data:image/png;base64,${readFileSync(
  join(process.cwd(), 'public', 'logo-mark.png'),
).toString('base64')}`

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0D100C',
          borderRadius: 7,
        }}
      >
        {/* Height-driven: the crest is taller than it is wide (224x304). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mark} alt="" height={26} />
      </div>
    ),
    size,
  )
}
