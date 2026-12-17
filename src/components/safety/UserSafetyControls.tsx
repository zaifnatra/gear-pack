"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { blockUser, unblockUser, getBlockState } from "@/app/actions/moderation";
import { Modal } from "@/components/ui/Modal";
import { ReportDialog } from "./ReportDialog";

type UserSafetyControlsProps = {
  userId: string; name: string; initialBlocked?: boolean; onChanged?: (blocked: boolean) => void; onDenied?: () => void;
};

export function UserSafetyControls(props: UserSafetyControlsProps) {
  return <UserSafetySession key={JSON.stringify([props.userId, props.initialBlocked])} {...props} />;
}

function UserSafetySession({ userId, name, initialBlocked, onChanged, onDenied }: UserSafetyControlsProps) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(initialBlocked !== undefined);
  const [state, setState] = useState<{ userId: string; blocked: boolean } | null>(initialBlocked !== undefined ? { userId, blocked: initialBlocked } : null);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const verified = state?.userId === userId;
  const blocked = verified && state.blocked;
  useEffect(() => {
    if (!expanded || verified) return;
    let cancelled = false;
    void getBlockState(userId).then(result => {
      if (cancelled) return;
      if (result.success && result.data) { setState({ userId, blocked: result.data.blockedByYou }); setError(""); }
      else if ("code" in result && typeof result.code === "string" && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code)) { setDenied(true); onDenied?.(); }
      else setError(result.error || "Could not load safety options.");
    }).catch(() => { if (!cancelled) setError("Could not load safety options."); });
    return () => { cancelled = true; };
  }, [expanded, userId, verified, retry, onDenied]);
  async function changeBlock() {
    if (busy.current || !verified) return;
    busy.current = true; setPending(true); setError("");
    const targetId = userId;
    try {
      const result = await (blocked ? unblockUser(targetId) : blockUser(targetId));
      if (!mounted.current) return;
      if (!result.success) {
        if ("code" in result && typeof result.code === "string" && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code)) { setDenied(true); onDenied?.(); }
        else setError(result.error || "Could not update blocking. Please try again.");
        return;
      }
      setState({ userId: targetId, blocked: !blocked }); setConfirmation(false);
      onChanged?.(!blocked); router.refresh();
    } catch { if (mounted.current) setError("Could not update blocking. Please try again."); }
    finally { busy.current = false; if (mounted.current) setPending(false); }
  }
  if (denied) return <p role="alert" className="text-sm text-red-700">Safety options are unavailable. Sign in again.</p>;
  return <div className="text-sm">
    <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-3 text-neutral-500">Safety options</summary>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className="min-h-11 text-neutral-600 dark:text-neutral-300" onClick={() => setReporting(true)}>Report user</button>
        <button type="button" className="min-h-11 text-neutral-600 dark:text-neutral-300" disabled={!verified || pending} onClick={() => setConfirmation(true)}>{blocked ? "Unblock user" : "Block user"}</button>
      </div>
      {!verified && !error && <p role="status" className="text-neutral-500">Loading safety options…</p>}
      {error && !confirmation && <div><p role="alert" className="text-red-700">{error}</p>{!verified && <button className="min-h-11 text-emerald-700" onClick={() => { setError(""); setRetry(value => value + 1); }}>Try again</button>}</div>}
    </details>
    {reporting && <ReportDialog key={userId} open onClose={() => setReporting(false)} targetType="USER" targetId={userId} targetLabel={name} />}
    <Modal isOpen={confirmation} onClose={() => { if (!busy.current) setConfirmation(false); }} title={`${blocked ? "Unblock" : "Block"} ${name}?`}>
      <p className="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{blocked ? "You can reconnect as friends after unblocking. Your old friendship will not be restored automatically." : "This stops private messages and removes your friendship. Shared trip chats remain available. You can unblock them in Settings."}</p>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex gap-3"><button disabled={pending || !verified} onClick={() => void changeBlock()} className="primary-button">{pending ? "Saving…" : blocked ? "Unblock" : "Block"}</button><button disabled={pending} onClick={() => setConfirmation(false)} className="secondary-button">Cancel</button></div>
    </Modal>
  </div>;
}
