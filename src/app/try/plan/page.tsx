import { GuestPlanner } from "@/components/guest/GuestPlanner";
import { PublicAppShell } from "@/components/layout/PublicAppShell";
export const metadata = {
  title: "Your packing plan",
  robots: { index: false, follow: false },
};
export default function PlanPage() {
  return (
    <PublicAppShell active="Trips" context="Your plan">
      <GuestPlanner embedded />
    </PublicAppShell>
  );
}
