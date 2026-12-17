import Link from "next/link";
import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getGearItems } from "@/app/actions/gear";
import { ListingForm } from "@/components/marketplace/ListingForm";
export default async function NewListingPage({
  searchParams,
}: {
  searchParams: Promise<{ gear?: string }>;
}) {
  const userId = await getActionUserId();
  if (!userId) redirect("/login?next=%2Fdashboard%2Fmarketplace%2Fnew");
  const [{ gear }, result] = await Promise.all([
    searchParams,
    getGearItems(userId),
  ]);
  return (
    <div className="mx-auto max-w-xl space-y-7">
      <Link href="/dashboard/marketplace" className="text-sm text-emerald-700">
        My listings
      </Link>
      <div>
        <h1 className="font-heading text-3xl font-semibold">Sell your gear</h1>
        <p className="mt-2 text-sm text-neutral-500">
          List an item from your closet. No fees.
        </p>
      </div>
      {result.success ? (
        <ListingForm
          actorId={userId}
          items={result.data || []}
          initialGearId={gear}
        />
      ) : (
        <p role="alert">
          Your gear closet could not be loaded. Please refresh and try again.
        </p>
      )}
    </div>
  );
}
