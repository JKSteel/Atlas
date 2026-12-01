// Generates resources/atlas.ico: a shaded globe rendered from the day texture.
// Run with Electron (uses its image codecs, so no extra dependencies):
//   node_modules\electron\dist\electron.exe scripts\make-icon.js
const { app, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const TEXTURE = path.join(ROOT, 'assets', 'textures', 'earth-day-4k.jpg')
const OUT = path.join(ROOT, 'resources', 'atlas.ico')

const RENDER_SIZE = 512                  // supersampled; downscaled to each icon size
const ICON_SIZES = [256, 64, 48, 32, 24, 16]
const VIEW = { lat: 25, lng: 15 }        // globe centred on Europe/Africa
const LIGHT = normalise([-0.45, 0.55, 0.7])
const RIM = [200, 121, 65]               // amber atmosphere, as in the dark theme

function normalise(v) {
  const n = Math.hypot(...v)
  return v.map(c => c / n)
}

// Orthographic projection of the equirectangular texture onto a disc, with simple
// Lambert shading and a thin atmosphere glow. Returns BGRA pixels.
function renderGlobe(tex, texW, texH, size) {
  const out = Buffer.alloc(size * size * 4)
  const R = size * 0.44                  // globe radius; leaves room for the glow
  const c = size / 2
  const phi0 = VIEW.lat * Math.PI / 180, lam0 = VIEW.lng * Math.PI / 180

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5 - c) / R, y = (c - py - 0.5) / R
      const rho = Math.hypot(x, y)
      const i = (py * size + px) * 4

      if (rho > 1) {
        // Atmosphere: fades out over 8% of the radius beyond the edge
        const alpha = 0.55 * Math.max(0, 1 - (rho - 1) / 0.08) ** 2
        // nativeImage bitmaps use premultiplied alpha: colour channels scaled by opacity
        out[i] = Math.round(RIM[2] * alpha)
        out[i + 1] = Math.round(RIM[1] * alpha)
        out[i + 2] = Math.round(RIM[0] * alpha)
        out[i + 3] = Math.round(255 * alpha)
        continue
      }

      // Inverse orthographic projection: screen point -> lat/lng
      const z = Math.sqrt(1 - rho * rho)  // = cos of angular distance from centre
      const sinC = rho
      const lat = rho === 0 ? phi0
        : Math.asin(z * Math.sin(phi0) + (y * sinC * Math.cos(phi0)) / rho)
      const lng = lam0 + Math.atan2(x * sinC, rho * z * Math.cos(phi0) - y * sinC * Math.sin(phi0))

      const u = ((((lng * 180 / Math.PI) + 180) % 360) + 360) % 360 / 360
      const v = (90 - lat * 180 / Math.PI) / 180
      const ti = (Math.min(texH - 1, Math.floor(v * texH)) * texW + Math.min(texW - 1, Math.floor(u * texW))) * 4

      const shade = 0.3 + 0.85 * Math.max(0, x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2])
      // Soft amber tint toward the limb, blending into the glow
      const limb = Math.pow(1 - z, 3) * 0.6
      for (let ch = 0; ch < 3; ch++) {
        const base = Math.min(255, tex[ti + ch] * shade)
        out[i + ch] = Math.round(base * (1 - limb) + RIM[2 - ch] * limb)
      }
      out[i + 3] = 255
    }
  }
  return out
}

// ICO container holding PNG images (supported by Windows Vista and later)
function writeIco(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)             // type: icon
  header.writeUInt16LE(pngs.length, 4)
  let offset = header.length
  pngs.forEach(({ size, data }, k) => {
    const e = 6 + 16 * k
    header.writeUInt8(size >= 256 ? 0 : size, e)      // 0 means 256
    header.writeUInt8(size >= 256 ? 0 : size, e + 1)
    header.writeUInt16LE(1, e + 4)       // colour planes
    header.writeUInt16LE(32, e + 6)      // bits per pixel
    header.writeUInt32LE(data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...pngs.map(p => p.data)])
}

app.whenReady().then(() => {
  const texImage = nativeImage.createFromPath(TEXTURE)
  if (texImage.isEmpty()) throw new Error(`Couldn't read ${TEXTURE}`)
  const { width, height } = texImage.getSize()

  const pixels = renderGlobe(texImage.toBitmap(), width, height, RENDER_SIZE)
  const full = nativeImage.createFromBitmap(pixels, { width: RENDER_SIZE, height: RENDER_SIZE })
  const pngs = ICON_SIZES.map(size => ({
    size,
    data: full.resize({ width: size, height: size, quality: 'best' }).toPNG()
  }))

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, writeIco(pngs))
  console.log(`Wrote ${OUT} (${ICON_SIZES.join(', ')} px)`)
  app.quit()
})
