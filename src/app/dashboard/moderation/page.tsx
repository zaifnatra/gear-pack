import Link from "next/link";
import { notFound } from "next/navigation";
import { getActionUserId } from "@/lib/action-auth";
import { isModerator } from "@/lib/services/moderation";
import { getModerationReports } from "@/app/actions/moderation";
import { ModerationQueue } from "./ModerationQueue";

export const dynamic = "force-dynamic";
export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ status?: string; cursor?: string }> }) {
  const actorId = await getActionUserId();
  if (!actorId || !(await isModerator(actorId))) notFound();
  const params = await searchParams;
  const status = params.status === "REVIEWED" || params.status === "DISMISSED" ? params.status : "OPEN";
  const cursor = typeof params.cursor === "string" && params.cursor.length <= 100 ? params.cursor : undefined;
  const result = await getModerationReports(status, cursor);
  if (!result.success || !result.data) return <div className="space-y-4 p-6"><h1 className="font-heading text-2xl font-semibold">Review queue</h1><p role="alert">{result.error || "Could not load reports."}</p><Link href="/dashboard/moderation" className="secondary-button">Try again</Link></div>;
  return <ModerationQueue actorId={actorId} reports={result.data} status={status} nextCursor={result.nextCursor} operationalCounts={result.operationalCounts} />;
}
