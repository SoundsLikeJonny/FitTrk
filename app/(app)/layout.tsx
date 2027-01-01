import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { BottomNav } from '@/components/bottom-nav'
import { ActiveWorkoutBanner } from '@/components/active-workout-banner'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user) redirect('/login')
  return (
    <div data-app-shell className="min-h-screen bg-background pb-nav">
      <ActiveWorkoutBanner />
      {children}
      <BottomNav />
    </div>
  )
}
