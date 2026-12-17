"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

const subscribe = () => () => {};

export function ReservationDeadline({ until, refreshOnExpire = true }: {
  until: Date | string;
  refreshOnExpire?: boolean;
}) {
  return <ReservationDeadlineSession key={new Date(until).toISOString()} until={until} refreshOnExpire={refreshOnExpire} />;
}

function ReservationDeadlineSession({ until, refreshOnExpire }: { until: Date | string; refreshOnExpire: boolean }) {
  const { refresh } = useRouter();
  const [expired, setExpired] = useState(false);
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const timestamp = new Date(until).getTime();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setExpired(true);
      if (refreshOnExpire) refresh();
    }, Math.max(0, Math.min(timestamp - Date.now(), 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [timestamp, refresh, refreshOnExpire]);
  return <p className="text-xs text-neutral-500">
    {expired ? "Reservation expired. Checking availability…" : <>
      Held until <time dateTime={new Date(until).toISOString()}>{new Date(until).toLocaleString("en-CA", {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
        ...(hydrated ? {} : { timeZone: "UTC" }),
      })}</time>
    </>}
  </p>;
}
