"use client";

import { useState } from "react";
import Link from "next/link";
import { GearGrid } from "@/components/gear/GearGrid";
import { filterGear, type ClosetItem } from "@/lib/gear";
import { SocialAvatar } from "./SocialAvatar";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";
import { ReportDialog } from "@/components/safety/ReportDialog";

export function FriendClosetView({ profile, items }: {
  profile: { id?: string; username: string; fullName: string | null; avatarUrl: string | null };
  items: ClosetItem[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [reportingGear, setReportingGear] = useState<ClosetItem | null>(null);
  const name = profile.fullName || profile.username;
  const categories = Array.from(new Map(items.map(item => [item.category?.id || 'uncategorized', item.category?.name || 'Uncategorized'])).entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const visible = filterGear(items, query, category, 'name');

  return <div className="space-y-7">
    <Link href="/dashboard/social" className="inline-block py-2 text-sm text-neutral-500 hover:text-emerald-700">Friends</Link>
    <header className="flex flex-wrap items-center gap-4">
      <SocialAvatar src={profile.avatarUrl} name={name} size="lg" className="h-12 w-12" />
      <div className="min-w-0 flex-1"><h1 className="font-heading text-2xl font-semibold">{name}’s closet</h1><p className="mt-1 text-sm text-neutral-500">{items.length} {items.length === 1 ? 'item' : 'items'}</p></div>
      <Link href={profile.id ? `/dashboard/trips?create=true&friend=${encodeURIComponent(profile.id)}` : "/dashboard/trips"} className="primary-button">Choose a trip</Link>
    </header>
    {profile.id && <UserSafetyControls key={profile.id} userId={profile.id} name={name} />}
    {items.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 pb-5 dark:border-neutral-800"><label className="min-w-48 flex-1 sm:max-w-sm"><span className="sr-only">Search closet</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search gear" className="field" /></label><label><span className="sr-only">Filter closet by category</span><select className="field w-auto" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{categories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></div>}
    {!items.length ? <p className="py-10 text-sm text-neutral-500">{name} hasn’t added gear yet.</p> : !visible.length ? <div className="py-10"><p className="text-sm text-neutral-500">No matching gear.</p><button type="button" onClick={() => { setQuery(''); setCategory(''); }} className="mt-3 min-h-10 text-sm font-medium text-emerald-700">Clear filters</button></div> : <GearGrid items={visible} showWeight readOnly onReport={setReportingGear} />}
    {reportingGear && <ReportDialog key={reportingGear.id} open onClose={() => setReportingGear(null)} targetType="GEAR_ITEM" targetId={reportingGear.id} targetLabel={reportingGear.name} />}
  </div>;
}
