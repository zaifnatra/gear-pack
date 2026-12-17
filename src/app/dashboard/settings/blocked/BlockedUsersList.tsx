"use client";

import { useCallback, useState } from "react";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";

type Props = { actorId: string; users: { id: string; fullName: string | null; username: string }[] };
export function BlockedUsersList(props: Props) {
  return <BlockedUsersSession key={props.actorId} {...props} />;
}
function BlockedUsersSession({ users }: Props) {
  const [denied, setDenied] = useState(false);
  const deny = useCallback(() => setDenied(true), []);
  if (denied) return <p role="alert">Blocked users are unavailable. Sign in again.</p>;
  if (!users.length) return <p className="text-sm text-neutral-500">You haven’t blocked anyone.</p>;
  return <ul className="divide-y divide-neutral-200">{users.map(user => <li key={user.id} className="py-4"><p className="font-medium">{user.fullName || user.username}</p><UserSafetyControls userId={user.id} name={user.fullName || user.username} initialBlocked onDenied={deny} /></li>)}</ul>;
}
