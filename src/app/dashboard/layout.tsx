import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/layout/AppHeader";
import { BottomNav } from "@/components/layout/BottomNav";
import { Sidebar } from "@/components/layout/Sidebar";
import { AIChat } from "@/components/ai/AIChat";
import { getCurrentUser, getAccountProfile } from "@/lib/server-session";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const dbUser = await getAccountProfile(user.id);

  return (
    <>
      <Suspense fallback={null}>
        <AIChat isPaid={!!dbUser?.isPaid} />
      </Suspense>
      <div className="relative flex h-dvh min-h-0 overflow-hidden bg-[#fafbf8] font-sans dark:bg-neutral-950">
        {/* Desktop Sidebar */}
        <div className="z-20 hidden h-dvh shrink-0 md:flex">
          <Sidebar />
        </div>

        <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top Header */}
          <AppHeader />

          {/* Main Content Area */}
          <a href="#dashboard-content" className="skip-link">
            Skip to content
          </a>
          <main
            id="dashboard-content"
            className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pb-24 pt-6 sm:px-6 md:pb-8 lg:px-8 lg:pt-8 scrollbar-thin scrollbar-thumb-neutral-200 dark:scrollbar-thumb-neutral-800"
          >
            <div className="mx-auto max-w-7xl">{children}</div>
          </main>
        </div>

        {/* Mobile Bottom Navigation */}
        <div className="z-20 md:hidden">
          <BottomNav />
        </div>
      </div>
    </>
  );
}
