import { PublicAppShell } from "@/components/layout/PublicAppShell";
import { getCurrentUser } from "@/lib/server-session";
export default async function MarketplaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Public browsing stays available while optional session personalization retries.
  const signedIn = await getCurrentUser().then(user => !!user).catch(() => null);
  return (
    <PublicAppShell
      active="Used gear"
      context="Live marketplace"
      signedIn={signedIn}
    >
      {children}
    </PublicAppShell>
  );
}
