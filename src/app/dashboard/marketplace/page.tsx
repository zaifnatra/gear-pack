import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getMyListings, getMyReservations } from "@/app/actions/marketplace";
import { MyMarketplaceView } from "@/components/marketplace/MyMarketplaceView";
export default async function MyMarketplacePage() {
  const viewerId = await getActionUserId();
  if (!viewerId) redirect("/login?next=%2Fdashboard%2Fmarketplace");
  const [listings, reservations] = await Promise.all([
    getMyListings({ limit: 30 }, viewerId),
    getMyReservations({ limit: 30 }, viewerId),
  ]);
  return (
    <MyMarketplaceView
      viewerId={viewerId}
      listings={listings}
      reservations={reservations}
    />
  );
}
