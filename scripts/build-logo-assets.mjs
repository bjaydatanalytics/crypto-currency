/**
 * Derives the site's logo assets from the supplied brand artwork.
 *
 *   node scripts/build-logo-assets.mjs ~/Desktop/logo.jpeg
 *
 * The artwork arrives as a wide JPEG banner: the crest-and-wordmark lockup sits
 * in the upper left, over a photograph of coins. None of that photograph can go
 * in a header, and a JPEG cannot carry transparency, so this crops the lockup
 * out and rebuilds it as PNGs with a real alpha channel.
 *
 * Two assets come out:
 *   public/logo-lockup.png  crest + wordmark, for the main Logo component
 *   public/logo-mark.png    crest alone, for collapsed sidebars and the admin
 *
 * Re-run it if the artwork is ever replaced. Keeping this as a script rather
 * than committing hand-edited PNGs means the derivation is reviewable — anyone
 * can see exactly which pixels were taken and what was done to them.
 */

import { existsSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'

const source = process.argv[2] ?? 'C:/Users/HP/Desktop/logo.jpeg'

if (!existsSync(source)) {
  console.error(`Artwork not found: ${source}`)
  process.exit(1)
}

mkdirSync('public', { recursive: true })

/**
 * Measured from the supplied 1600x906 artwork by thresholding luminance in the
 * upper-left quadrant. Hard-coded rather than re-detected on every run: the
 * bokeh in the background is bright enough in places to confuse a detector,
 * and silently cropping the wrong region would be worse than failing.
 */
const LOCKUP = { left: 30, top: 45, width: 1104, height: 304 }
const MARK = { left: 30, top: 45, width: 224, height: 304 }

const meta = await sharp(source).metadata()
if (meta.width !== 1600 || meta.height !== 906) {
  console.error(
    `Expected the 1600x906 artwork, got ${meta.width}x${meta.height}.\n` +
      'The crop boxes are measured against that exact image — re-measure before running.',
  )
  process.exit(1)
}

/**
 * Turns the black backdrop into transparency.
 *
 * The artwork is gold on near-black, so luminance is a good stand-in for
 * coverage: background pixels are dark, artwork pixels are bright. Everything
 * below `floor` becomes fully transparent, everything above `ceiling` fully
 * opaque, and the narrow band between them carries the anti-aliased edges.
 *
 * The colour is then un-premultiplied (`rgb / alpha`). Edge pixels in the
 * source are mixed with the black behind them; pasted onto a pale background
 * without this correction, every letter picks up a dirty grey halo.
 */
async function knockOutBlackMatte(region) {
  const { data, info } = await sharp(source)
    .extract(region)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const { width, height, channels } = info
  const floor = 16
  const ceiling = 72
  const out = Buffer.alloc(width * height * 4)

  for (let pixel = 0; pixel < width * height; pixel++) {
    const i = pixel * channels
    const o = pixel * 4

    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]

    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const coverage = Math.min(1, Math.max(0, (luminance - floor) / (ceiling - floor)))
    const alpha = Math.round(coverage * 255)

    if (alpha === 0) {
      out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0
      continue
    }

    out[o] = Math.min(255, Math.round((r * 255) / alpha))
    out[o + 1] = Math.min(255, Math.round((g * 255) / alpha))
    out[o + 2] = Math.min(255, Math.round((b * 255) / alpha))
    out[o + 3] = alpha
  }

  despeckle(out, width, height)

  return sharp(out, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 })
}

/**
 * Removes stray background that survived the knockout.
 *
 * The artwork sits on a photograph with gold bokeh behind it, and the brightest
 * of those blurred highlights clear the alpha floor — leaving faint specks
 * floating beside the wordmark that are plainly visible once the lockup is
 * composited onto a card.
 *
 * Raising the floor would remove them, but at the cost of eating the
 * anti-aliased edges of the real letterforms. Instead each connected island is
 * measured: bokeh is small *and* dim, while artwork is either large or bright.
 * The alpha test is what protects the dots over the three "i"s, which are
 * small components but fully opaque.
 */
function despeckle(rgba, width, height) {
  const MAX_SPECK_PIXELS = 1000
  const MIN_SOLID_ALPHA = 140

  const seen = new Uint8Array(width * height)
  const stack = []

  for (let start = 0; start < width * height; start++) {
    if (seen[start] || rgba[start * 4 + 3] === 0) continue

    const island = []
    let peakAlpha = 0

    seen[start] = 1
    stack.push(start)

    while (stack.length > 0) {
      const pixel = stack.pop()
      island.push(pixel)

      const alpha = rgba[pixel * 4 + 3]
      if (alpha > peakAlpha) peakAlpha = alpha

      const x = pixel % width
      const y = (pixel - x) / width

      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue

        const neighbour = ny * width + nx
        if (seen[neighbour] || rgba[neighbour * 4 + 3] === 0) continue

        seen[neighbour] = 1
        stack.push(neighbour)
      }
    }

    if (island.length < MAX_SPECK_PIXELS && peakAlpha < MIN_SOLID_ALPHA) {
      for (const pixel of island) {
        rgba[pixel * 4] = 0
        rgba[pixel * 4 + 1] = 0
        rgba[pixel * 4 + 2] = 0
        rgba[pixel * 4 + 3] = 0
      }
    }
  }
}

for (const [name, region] of [
  ['logo-lockup', LOCKUP],
  ['logo-mark', MARK],
]) {
  const image = await knockOutBlackMatte(region)
  const info = await image.toFile(`public/${name}.png`)
  console.log(`public/${name}.png  ${info.width}x${info.height}  ${(info.size / 1024).toFixed(1)} KB`)
}

/**
 * Contact sheets, so the result can actually be looked at before it ships.
 * A knockout that leaves a grey halo is obvious against white and invisible
 * against the dark theme the artwork was designed for.
 */
for (const background of [
  { name: 'on-dark', value: { r: 13, g: 16, b: 12, alpha: 1 } },
  { name: 'on-light', value: { r: 255, g: 255, b: 255, alpha: 1 } },
]) {
  await sharp({
    create: { width: 1420, height: 364, channels: 4, background: background.value },
  })
    .composite([
      { input: 'public/logo-lockup.png', left: 30, top: 30 },
      { input: 'public/logo-mark.png', left: 1166, top: 30 },
    ])
    .png()
    .toFile(`public/_preview-${background.name}.png`)
}

console.log('\nPreviews written to public/_preview-on-dark.png and public/_preview-on-light.png')
console.log('Delete those once checked — they are not site assets.')
