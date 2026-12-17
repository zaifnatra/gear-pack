import { DemoApp } from "@/components/guest/DemoApp";
export const metadata = {
  title: "Explore GearPack",
  robots: { index: false, follow: false },
};
export default async function TryPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; trip?: string }>;
}) {
  const { view, trip } = await searchParams;
  const initialView =
    view === "friends"
      ? "Friends"
      : view === "trips"
        ? "Trips"
        : view === "gear"
          ? "Gear closet"
          : view === "messages"
            ? "Messages"
            : view === "marketplace"
              ? "Used gear"
              : "Basecamp";
  return (
    <DemoApp
      initialView={initialView}
      resumeTrip={view === "trips" && trip === "custom"}
      initialTrip={
        view === "trips" && (trip === "algonquin" || trip === "bruce")
          ? trip
          : undefined
      }
    />
  );
}
