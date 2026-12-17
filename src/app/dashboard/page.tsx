import { DashboardView } from "@/components/dashboard/DashboardView";
import { redirect } from "next/navigation";
import { getCurrentUser, getAccountProfile } from "@/lib/server-session";
import { getBasecamp } from "@/lib/services/basecamp";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [profile, basecamp] = await Promise.all([
    getAccountProfile(user.id),
    getBasecamp(user.id),
  ]);
  return (
    <DashboardView
      name={profile?.fullName?.split(" ")[0] || profile?.username || "explorer"}
      {...basecamp}
    />
  );
}
