import React from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { registerSW } from 'virtual:pwa-register'
import { bootstrap } from './db/bootstrap'
import App from './App'
import './index.css'

bootstrap()

// The Android app ships its files inside the APK. A service worker there would
// keep serving the previous version after an app update.
if (!Capacitor.isNativePlatform()) {
  const updateSW = registerSW({
    onNeedRefresh() {
      updateSW(true)
    },
    onOfflineReady() {
      console.log('[PWA] App ready to work offline')
    },
  })
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
