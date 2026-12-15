import { PublicAppShell } from "@/components/layout/PublicAppShell";
import { getCurrentUser } from "@/lib/server-session";
export default async function MarketplaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  return (
    <PublicAppShell
      active="Used gear"
      context="Live marketplace"
      signedIn={!!user}
    >
      {children}
    </PublicAppShell>
  );
}
