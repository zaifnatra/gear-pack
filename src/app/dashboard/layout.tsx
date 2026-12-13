import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { AppHeader } from "@/components/layout/AppHeader"
import { BottomNav } from "@/components/layout/BottomNav"
import { Sidebar } from "@/components/layout/Sidebar"
import { AIChat } from "@/components/ai/AIChat"
import { createClient } from "@/lib/supabase/server"
import { prisma } from "@/lib/prisma"

export default async function DashboardLayout({
    children,
}: Readonly<{
    children: React.ReactNode
}>) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) redirect('/login')
    const dbUser = user ? await prisma.user.findUnique({ where: { id: user.id }, select: { isPaid: true } }) : null

    return (
        <>
            <Suspense fallback={null}>
                <AIChat isPaid={!!dbUser?.isPaid} />
            </Suspense>
            <div className="relative flex min-h-dvh flex-col bg-neutral-50/50 dark:bg-neutral-950 md:flex-row overflow-hidden font-sans">
                <div className="pointer-events-none fixed inset-0 overflow-hidden dark:opacity-10" aria-hidden="true">
                    <div className="absolute -left-[10%] -top-[10%] h-[40%] w-[40%] rounded-full bg-emerald-100/50 blur-[100px]" />
                    <div className="absolute -bottom-[10%] -right-[10%] h-[40%] w-[40%] rounded-full bg-teal-100/40 blur-[100px]" />
                </div>
                {/* Desktop Sidebar */}
                <div className="z-20 hidden md:flex h-dvh">
                    <Sidebar />
                </div>

                <div className="relative z-10 flex min-w-0 flex-1 flex-col h-dvh overflow-hidden">
                    {/* Top Header */}
                    <AppHeader />

                    {/* Main Content Area */}
                    <a href="#dashboard-content" className="skip-link">Skip to content</a>
                    <main id="dashboard-content" className="flex-1 overflow-y-auto p-4 pb-24 md:p-6 md:pb-6 scrollbar-thin scrollbar-thumb-neutral-200 dark:scrollbar-thumb-neutral-800">
                        <div className="mx-auto max-w-7xl">
                            {children}
                        </div>
                    </main>
                </div>

                {/* Mobile Bottom Navigation */}
                <div className="z-20 md:hidden">
                    <BottomNav />
                </div>
            </div>
        </>
    )
}
