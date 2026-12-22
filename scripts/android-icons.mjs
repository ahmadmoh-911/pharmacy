// Regenerates the Android launcher icons from the logo.
import sharp from 'sharp'

const RES = 'android/app/src/main/res'
const LOGO = 'public/logo.png'
const BLACK = { r: 0, g: 0, b: 0, alpha: 1 }

const onBlack = (width, height, logoSize) =>
  sharp(LOGO)
    .resize(logoSize, logoSize)
    .toBuffer()
    .then((logo) =>
      sharp({ create: { width, height, channels: 4, background: BLACK } })
        .composite([{ input: logo }])
        .png(),
    )

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

for (const [density, scale] of Object.entries(DENSITIES)) {
  const dir = `${RES}/mipmap-${density}`
  const size = 48 * scale
  const layer = 108 * scale
  // Launchers crop the adaptive layer to its middle 66 of 108 dp.
  await (await onBlack(layer, layer, Math.round(60 * scale))).toFile(`${dir}/ic_launcher_foreground.png`)
  const icon = await (await onBlack(size, size, Math.round(size * 0.8))).toBuffer()
  for (const [name, radius] of [['ic_launcher', size * 0.2], ['ic_launcher_round', size / 2]]) {
    const mask = Buffer.from(
      `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}"/></svg>`,
    )
    await sharp(icon).composite([{ input: mask, blend: 'dest-in' }]).png().toFile(`${dir}/${name}.png`)
  }
}
