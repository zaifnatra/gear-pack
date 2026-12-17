"use client";

import { useId, useRef, useState } from "react";
import { createReport } from "@/app/actions/moderation";
import { Modal } from "@/components/ui/Modal";

export type ReportTarget = "USER" | "MESSAGE" | "TRIP" | "GEAR_ITEM" | "MARKETPLACE_LISTING";
type ReportDialogProps = {
  open: boolean; onClose: () => void; targetType: ReportTarget; targetId: string; targetLabel: string;
};
export function ReportDialog(props: ReportDialogProps) {
  return <ReportDialogSession key={JSON.stringify([props.targetType, props.targetId])} {...props} />;
}
function ReportDialogSession({ open, onClose, targetType, targetId, targetLabel }: ReportDialogProps) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const busy = useRef(false);
  async function submit() {
    if (busy.current) return;
    if (!reason.trim()) { setError("Describe the issue before sending."); return; }
    busy.current = true; setPending(true); setError("");
    try {
      const result = await createReport({ targetType, targetId, reason: reason.trim() });
      if (!result.success) setError(result.error || "Could not send your report. Please try again.");
      else setSent(true);
    } catch { setError("Could not send your report. Please try again."); }
    finally { busy.current = false; setPending(false); }
  }
  return <Modal isOpen={open} onClose={() => { if (!busy.current) onClose(); }} title={sent ? "Report sent" : `Report ${targetLabel}`}>
    {sent ? <div className="space-y-5"><p role="status" className="text-sm text-neutral-600 dark:text-neutral-300">Your report is in the review queue.</p><button className="primary-button" onClick={onClose}>Done</button></div> :
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label className="block text-sm" htmlFor={reasonId}>What happened?</label>
        <textarea id={reasonId} className="field min-h-28" autoFocus value={reason} onChange={event => setReason(event.target.value)} maxLength={500} required disabled={pending} />
        <p className="text-xs text-neutral-500">Up to 500 characters. Please leave out passwords and contact details.</p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-3"><button type="submit" disabled={pending || !reason.trim()} className="primary-button">{pending ? "Sending…" : "Send report"}</button><button type="button" disabled={pending} className="secondary-button" onClick={onClose}>Cancel</button></div>
      </form>}
  </Modal>;
}

type ReportButtonProps = {
  targetType: ReportTarget; targetId: string; targetLabel: string; label?: string;
};
export function ReportButton(props: ReportButtonProps) {
  return <ReportButtonSession key={JSON.stringify([props.targetType, props.targetId])} {...props} />;
}
function ReportButtonSession({ targetType, targetId, targetLabel, label = "Report" }: ReportButtonProps) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="min-h-11 text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100" onClick={() => setOpen(true)}>{label}</button>{open && <ReportDialog open onClose={() => setOpen(false)} targetType={targetType} targetId={targetId} targetLabel={targetLabel} />}</>;
}
