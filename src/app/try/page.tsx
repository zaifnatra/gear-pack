import { DemoApp } from "@/components/guest/DemoApp";
export const metadata = {
  title: "Explore GearPack",
  robots: { index: false, follow: false },
};
export default async function TryPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const initialView =
    view === "friends" ? "Friends" : view === "trips"
      ? "Trips"
      : view === "gear"
        ? "Gear closet"
        : view === "messages"
          ? "Messages"
          : view === "marketplace"
            ? "Used gear"
            : "Basecamp";
  return <DemoApp initialView={initialView} />;
}
