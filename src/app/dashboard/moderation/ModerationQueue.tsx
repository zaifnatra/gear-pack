"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateReportStatus, withdrawReportedListing } from "@/app/actions/moderation";
import { Modal } from "@/components/ui/Modal";

type Status = "OPEN" | "REVIEWED" | "DISMISSED";
export type QueueReport = {
  id: string; targetType: string; reason: string; createdAt: Date | string; status: Status;
  preview: string | null; targetUrl: string | null;
  canWithdrawListing?: boolean;
  reporter: { id: string; username: string; fullName: string | null; avatarUrl: string | null };
};
export function ModerationQueue(props: Parameters<typeof ModerationSession>[0]) {
  return <ModerationSession key={props.actorId || "moderator"} {...props} />;
}
function ModerationSession({ reports, status, nextCursor, operationalCounts }: { actorId?: string; reports: QueueReport[]; status: Status; nextCursor?: string | null; operationalCounts?: { failedAccountDeletions: number; pendingAccountDeletions: number } }) {
  const [denied, setDenied] = useState(false);
  if (denied) return <div className="p-6"><h1 className="font-heading text-2xl font-semibold">Review queue</h1><p role="alert" className="mt-4 text-sm text-red-700">Moderator access is unavailable. Sign in again.</p></div>;
  return <div className="mx-auto max-w-3xl space-y-6 p-6">
    <Link className="text-sm text-neutral-500" href="/dashboard/settings">Settings</Link>
    <h1 className="font-heading text-2xl font-semibold">Review queue</h1>
    <nav aria-label="Report status" className="flex gap-5 border-b border-neutral-200 pb-3">{(["OPEN", "REVIEWED", "DISMISSED"] as const).map(value => <Link key={value} aria-current={status === value ? "page" : undefined} className={`min-h-11 py-3 text-sm ${status === value ? "font-semibold text-emerald-700" : "text-neutral-500"}`} href={`/dashboard/moderation?status=${value}`}>{value === "OPEN" ? "Open" : value === "REVIEWED" ? "Reviewed" : "Dismissed"}</Link>)}</nav>
    <p className="text-sm text-neutral-500">Changing a report’s status does not remove the content.</p>
    {operationalCounts && (operationalCounts.failedAccountDeletions > 0 || operationalCounts.pendingAccountDeletions > 0) && <p className="rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">Account cleanup: {operationalCounts.failedAccountDeletions} failed, {operationalCounts.pendingAccountDeletions} pending.</p>}
    {!reports.length && <p className="py-8 text-sm text-neutral-500">No reports in this queue.</p>}
    <div className="space-y-4">{reports.map(report => <ReportRow key={`${report.id}:${report.status}`} report={report} onDenied={() => setDenied(true)} />)}</div>
    {nextCursor && <Link className="secondary-button" href={`/dashboard/moderation?status=${status}&cursor=${encodeURIComponent(nextCursor)}`}>Next reports</Link>}
  </div>;
}
function ReportRow({ report, onDenied }: { report: QueueReport; onDenied: () => void }) {
  const router = useRouter();
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Status | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removed, setRemoved] = useState(false);
  async function update(status: Status, withdraw = false) {
    if (busy.current) return;
    busy.current = true; setPending(true); setError("");
    try {
      const result = await (withdraw ? withdrawReportedListing(report.id) : updateReportStatus(report.id, status));
      if (!mounted.current) return;
      if (!result.success) {
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || "")) onDenied();
        else setError(result.error || "Could not update this report.");
      }
      else { setSaved(status); if (withdraw) { setRemoved(true); setRemoving(false); } router.refresh(); }
    } catch { if (mounted.current) setError("Could not update this report. Please try again."); }
    finally { busy.current = false; if (mounted.current) setPending(false); }
  }
  const current = saved || report.status;
  const targetUrl = report.targetUrl?.startsWith("/") && !report.targetUrl.startsWith("//") && !report.targetUrl.includes("\\") ? report.targetUrl : null;
  return <article className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
    <p className="text-xs text-neutral-500">{report.targetType.toLowerCase().replaceAll("_", " ")} · {new Date(report.createdAt).toLocaleDateString()} · Reported by @{report.reporter.username}</p>
    {report.preview && <p className="break-words text-sm text-neutral-600 dark:text-neutral-300">{report.preview}</p>}
    <p className="whitespace-pre-wrap break-words text-sm">{report.reason}</p>
    {targetUrl && <Link href={targetUrl} className="inline-block min-h-11 py-3 text-sm text-emerald-700">Open target</Link>}
    {error && !removing && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="text-sm text-emerald-700">{removed ? "Listing removed from the marketplace. Report reviewed." : `Report ${saved.toLowerCase()}.`}</p>}
    <div className="flex flex-wrap gap-3">{current !== "REVIEWED" && <button disabled={pending} className="secondary-button" onClick={() => void update("REVIEWED")}>Mark reviewed</button>}{current !== "DISMISSED" && <button disabled={pending} className="secondary-button" onClick={() => void update("DISMISSED")}>Dismiss</button>}{current !== "OPEN" && <button disabled={pending} className="secondary-button" onClick={() => void update("OPEN")}>Reopen</button>}</div>
    {report.targetType === "MARKETPLACE_LISTING" && report.canWithdrawListing === true && !removed && <button disabled={pending} className="min-h-11 text-sm text-red-700" onClick={() => { setError(""); setRemoving(true); }}>Remove listing</button>}
    <Modal isOpen={removing} onClose={() => { if (!busy.current) setRemoving(false); }} title="Remove this listing?">
      <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">This removes the listing from the public marketplace, cancels its current reservation, and marks this report reviewed. The seller’s gear remains in their closet.</p>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex gap-3"><button disabled={pending} className="primary-button" onClick={() => void update("REVIEWED", true)}>{pending ? "Removing…" : "Confirm removal"}</button><button disabled={pending} className="secondary-button" onClick={() => setRemoving(false)}>Cancel</button></div>
    </Modal>
  </article>;
}
