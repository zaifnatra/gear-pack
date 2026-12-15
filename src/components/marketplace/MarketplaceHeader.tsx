import Link from "next/link";
export function MarketplaceHeader({
  signedIn = false,
}: {
  signedIn?: boolean;
}) {
  return (
    <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5">
        <Link href="/" className="font-heading text-xl font-semibold">
          GearPack
        </Link>
        <nav
          aria-label="Marketplace navigation"
          className="flex items-center gap-4 text-sm"
        >
          <Link href="/marketplace" className="font-medium text-emerald-700">
            Used gear
          </Link>
          <Link
            href={
              signedIn
                ? "/dashboard/marketplace"
                : "/login?next=%2Fdashboard%2Fmarketplace"
            }
            className="secondary-button"
          >
            {signedIn ? "My listings & reservations" : "Sign in to sell"}
          </Link>
        </nav>
      </div>
    </header>
  );
}
