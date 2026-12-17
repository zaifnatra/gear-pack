"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { refreshInbox } from "@/lib/hooks/use-visible-polling";

/** The keyed caller owns this action's lifetime and displayed account. */
export function useFriendAction() {
  const router = useRouter();
  const active = useRef(true);
  const busy = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function run(
    label: string,
    operation: () => Promise<{ success: boolean; error?: string }>,
  ) {
    if (busy.current || !active.current) return;
    busy.current = true;
    setPending(label);
    try {
      const result = await operation();
      if (!active.current) return;
      if (result.success) {
        refreshInbox();
        router.refresh();
      }
      else toast.error(result.error || "Could not update this connection.");
    } catch {
      if (active.current) toast.error("Could not update this connection. Try again.");
    } finally {
      busy.current = false;
      if (active.current) setPending(null);
    }
  }
  return { pending, run };
}
