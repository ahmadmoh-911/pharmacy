import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning'
import SplashScreen from './components/SplashScreen'
import AppLayout from './components/layout/AppLayout'
import { db } from './db'
import { runAutoBackup } from './lib/backup'

const Dashboard = lazy(() => import('./pages/Dashboard'))

const POS = lazy(() => import('./pages/POS'))

const Inventory = lazy(() => import('./pages/Inventory'))

const Accounts = lazy(() => import('./pages/Accounts'))

const Suppliers = lazy(() => import('./pages/Suppliers'))

const Analytics = lazy(() => import('./pages/Analytics'))

const Settings = lazy(() => import('./pages/Settings'))

function PageFallback() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <span className="material-symbols-outlined text-primary animate-spin">progress_activity</span>
    </div>
  )
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true)

  useEffect(() => {
    let active = true

    db.settings.get('preferences').then((prefs) => {
      if (active && prefs?.value?.darkMode && typeof document !== 'undefined') {
        document.documentElement.classList.add('dark')
      }
    })

    if (Capacitor.isNativePlatform()) {
      BarcodeScanner.install()
        .catch(
          () =>
            BarcodeScanner.installGoogleBarcodeScannerModule &&
            BarcodeScanner.installGoogleBarcodeScannerModule(),
        )
        .catch(() => {})
    }

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const roll = () => {
      db.rollDay().catch((err) => console.warn('[daily] rollover failed', err))
      runAutoBackup().catch((err) => console.warn('[backup] automatic copy failed', err))
    }

    // Asks the browser not to clear the data when the device runs low on space.
    navigator.storage?.persist?.().catch(() => {})

    roll()
    const interval = setInterval(roll, 30000)

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        roll()
      }
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [])

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
      <Routes>
        <Route element={<AppLayout />}>
          <Route
            index
            element={
              <Suspense fallback={<PageFallback />}>
                <Dashboard />
              </Suspense>
            }
          />
          <Route
            path="pos"
            element={
              <Suspense fallback={<PageFallback />}>
                <POS />
              </Suspense>
            }
          />
          <Route
            path="inventory"
            element={
              <Suspense fallback={<PageFallback />}>
                <Inventory />
              </Suspense>
            }
          />
          <Route
            path="accounts"
            element={
              <Suspense fallback={<PageFallback />}>
                <Accounts />
              </Suspense>
            }
          />
          <Route
            path="suppliers"
            element={
              <Suspense fallback={<PageFallback />}>
                <Suppliers />
              </Suspense>
            }
          />
          <Route
            path="analytics"
            element={
              <Suspense fallback={<PageFallback />}>
                <Analytics />
              </Suspense>
            }
          />
          <Route
            path="settings"
            element={
              <Suspense fallback={<PageFallback />}>
                <Settings />
              </Suspense>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
