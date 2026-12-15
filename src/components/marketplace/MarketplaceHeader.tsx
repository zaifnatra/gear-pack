import Link from "next/link";
export function MarketplaceHeader({
  signedIn = false,
}: {
  signedIn?: boolean;
}) {
  return (
    <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <Link href="/" className="font-heading text-xl font-semibold">
          GearPack
        </Link>
        <nav
          aria-label="Marketplace navigation"
          className="flex items-center gap-5 text-sm"
        >
          <Link
            href="/marketplace"
            className="hidden text-neutral-500 hover:text-emerald-700 sm:block"
          >
            Used gear
          </Link>
          <Link
            href={
              signedIn
                ? "/dashboard/marketplace"
                : "/login?next=%2Fdashboard%2Fmarketplace"
            }
            className="font-medium text-emerald-700 hover:underline"
          >
            {signedIn ? "My gear" : "Sign in"}
          </Link>
        </nav>
      </div>
    </header>
  );
}
