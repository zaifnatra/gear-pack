import { GuestPlanner } from "@/components/guest/GuestPlanner";
export const metadata = {
  title: "Start packing",
  robots: { index: false, follow: false },
};
export default function TryPage() {
  return <GuestPlanner />;
}
