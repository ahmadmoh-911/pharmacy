import { Outlet } from 'react-router-dom'
import { AutoSync } from '../../hooks/useAutoSync'
import AndroidAppPrompt from '../AndroidAppPrompt'
import { ToastProvider } from '../ui/Toast'
import BottomNav from './BottomNav'
import ConnectionStatusBanner from './ConnectionStatusBanner'
import MobileHeader from './MobileHeader'
import TopNav from './TopNav'

export default function AppLayout() {
  return (
    <div className="min-h-dvh bg-background">
      <AutoSync />
      <ConnectionStatusBanner />
      <ToastProvider>
        <TopNav />
        <MobileHeader />
        <main className="pt-[116px] md:pt-0 pb-24 md:pb-0">
          <div className="mx-auto w-full max-w-[1440px]">
            <AndroidAppPrompt />
            <Outlet />
          </div>
        </main>
        <BottomNav />
      </ToastProvider>
    </div>
  )
}
