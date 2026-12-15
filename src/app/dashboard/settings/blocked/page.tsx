import Link from "next/link";
import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getBlockedUsers } from "@/app/actions/moderation";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";

export const dynamic = "force-dynamic";
export default async function BlockedUsersPage() {
  if (!(await getActionUserId())) redirect("/login?next=%2Fdashboard%2Fsettings%2Fblocked");
  const result = await getBlockedUsers();
  return <div className="mx-auto max-w-2xl space-y-6 p-6">
    <Link href="/dashboard/settings" className="text-sm text-neutral-500">Settings</Link>
    <h1 className="font-heading text-2xl font-semibold">Blocked users</h1>
    {!result.success ? <div><p role="alert">{result.error || "Could not load blocked users."}</p><Link href="/dashboard/settings/blocked" className="secondary-button mt-4">Try again</Link></div> : !result.data?.length ? <p className="text-sm text-neutral-500">You haven’t blocked anyone.</p> : <ul className="divide-y divide-neutral-200">{result.data.map(user => <li key={user.id} className="py-4"><p className="font-medium">{user.fullName || user.username}</p><UserSafetyControls userId={user.id} name={user.fullName || user.username} initialBlocked /></li>)}</ul>}
  </div>;
}
