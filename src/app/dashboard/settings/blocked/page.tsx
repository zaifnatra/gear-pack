import Link from "next/link";
import { redirect } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { getBlockedUsers } from "@/app/actions/moderation";
import { BlockedUsersList } from "./BlockedUsersList";

export const dynamic = "force-dynamic";
export default async function BlockedUsersPage() {
  const actorId = await getActionUserId();
  if (!actorId) redirect("/login?next=%2Fdashboard%2Fsettings%2Fblocked");
  const result = await getBlockedUsers();
  return <div className="mx-auto max-w-2xl space-y-6 p-6">
    <Link href="/dashboard/settings" className="text-sm text-neutral-500">Settings</Link>
    <h1 className="font-heading text-2xl font-semibold">Blocked users</h1>
    {!result.success ? <div><p role="alert">{result.error || "Could not load blocked users."}</p><Link href="/dashboard/settings/blocked" className="secondary-button mt-4">Try again</Link></div> : <BlockedUsersList actorId={actorId} users={result.data || []} />}
  </div>;
}
