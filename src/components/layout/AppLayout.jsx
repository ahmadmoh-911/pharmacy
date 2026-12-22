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
        <main className="pt-[var(--header-height)] lg:pt-0 pb-[calc(var(--bottom-bar-height)+1rem)]">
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
