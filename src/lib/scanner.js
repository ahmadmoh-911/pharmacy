import { Capacitor } from '@capacitor/core'
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning'

/**
 * Keeps digits only, so codes compare equal whatever spaces or dashes they carry.
 */
export const normalizeBarcode = (code) => String(code || '').replace(/\D/g, '')

const FORMATS = [
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Code128,
  BarcodeFormat.Code39,
  BarcodeFormat.Code93,
]

let installPromise = null

function ensureInstalled() {
  installPromise ||= BarcodeScanner.install()
    .catch(() => {
      if (typeof BarcodeScanner.installGoogleBarcodeScannerModule == 'function') {
        return BarcodeScanner.installGoogleBarcodeScannerModule()
      }

      throw new Error('scanner unavailable')
    })
    .catch(() => {})

  return installPromise
}

async function isModuleAvailable() {
  try {
    return (await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()).available
  } catch {
    return false
  }
}

/**
 * Google's scanner module is downloaded on demand; waits up to 30 seconds for it.
 */
async function prepareModule() {
  await ensureInstalled()

  if (await isModuleAvailable()) {
    return true
  }

  if (typeof BarcodeScanner.installGoogleBarcodeScannerModule == 'function') {
    try {
      await BarcodeScanner.installGoogleBarcodeScannerModule()
    } catch {}
  }

  for (let i = 0; i < 30; i++) {
    if (await isModuleAvailable()) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }

  return false
}

let scanning = false

/**
 * Opens the native barcode scanner.
 * Resolves to { status, code? } where status is one of: ok, cancelled, busy,
 * unsupported (not on a phone), module-unavailable, error.
 */
export async function scanBarcode() {
  if (!Capacitor.isNativePlatform()) {
    return {
      status: 'unsupported',
    }
  }

  if (scanning) {
    return {
      status: 'busy',
    }
  }

  scanning = true

  try {
    if (!(await prepareModule())) {
      return {
        status: 'module-unavailable',
      }
    }

    let lastError = null

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await BarcodeScanner.scan({
          autoZoom: true,
          formats: FORMATS,
        })

        const barcode = result?.barcodes?.[0]
        const value = (barcode?.displayValue || barcode?.rawValue || '').trim()

        if (value) {
          return {
            status: 'ok',
            code: normalizeBarcode(value) || value,
          }
        }

        return {
          status: 'cancelled',
        }
      } catch (err) {
        const message = String(err?.message || err || '')
        if (/cancel/i.test(message)) {
          return {
            status: 'cancelled',
          }
        }
        lastError = err
        await new Promise((resolve) => setTimeout(resolve, 400))
      }
    }

    return {
      status: 'error',
      error: lastError,
    }
  } finally {
    scanning = false
  }
}
