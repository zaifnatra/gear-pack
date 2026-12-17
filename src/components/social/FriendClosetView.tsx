"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { filterGear, formatWeight, type ClosetItem } from "@/lib/gear";
import { canOptimizeImage } from "@/lib/images";
import { FRIEND_CLOSET_IMAGE_SIZES } from "@/lib/card-image-sizes";
import { getCategoryDefaultImage } from "@/lib/constants/category-images";
import { getFriendClosetPage } from "@/app/actions/gear";
import { SocialAvatar } from "./SocialAvatar";
import { ClosetTripPicker } from "./ClosetTripPicker";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";
import { ReportDialog } from "@/components/safety/ReportDialog";

type FriendClosetItem = ClosetItem & {
  marketplaceStatus?: "ACTIVE" | "RESERVED" | "SOLD" | "WITHDRAWN" | null;
};
const canPack = (item: FriendClosetItem) =>
  item.condition !== "RETIRED" &&
  (!item.marketplaceStatus || item.marketplaceStatus === "WITHDRAWN");

type Props = {
  profile: {
    id?: string;
    username: string;
    fullName: string | null;
    avatarUrl: string | null;
  };
  items: FriendClosetItem[];
  viewerId?: string;
  nextCursor?: string | null;
  total?: number;
  categoryCounts?: { id: string | null; name: string; count: number }[];
  initialQuery?: string;
  initialCategory?: string;
};

export function FriendClosetView(props: Props) {
  return (
    <FriendClosetSession
      key={JSON.stringify([
        props.profile.id || props.profile.username,
        props.viewerId,
      ])}
      {...props}
    />
  );
}

function FriendClosetSession({
  profile,
  items: initialItems,
  viewerId,
  nextCursor = null,
  total: initialTotal, categoryCounts: initialCounts, initialQuery = "", initialCategory = "",
}: Props) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(nextCursor);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [denied, setDenied] = useState(false);
  const busy = useRef<{ generation: number; request: number } | null>(null);
  const mounted = useRef(true);
  const request = useRef(0);
  useEffect(() => {
    mounted.current = true;
    const version = request;
    return () => {
      mounted.current = false;
      version.current++;
    };
  }, []);
  const [generation, setGeneration] = useState(0);
  const [sourceItems, setSourceItems] = useState(initialItems);
  const [query, setQuery] = useState(initialQuery);
  const [total, setTotal] = useState(initialTotal);
  const [counts, setCounts] = useState(initialCounts);
  const serverSearch = initialTotal !== undefined;
  const [loadedFilter, setLoadedFilter] = useState(JSON.stringify([initialQuery.trim(), initialCategory]));
  const [snapshots, setSnapshots] = useState(() => new Map(initialItems.map(item => [item.id, item])));
  const [category, setCategory] = useState(initialCategory);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [choosingTrip, setChoosingTrip] = useState(false);
  const [added, setAdded] = useState<{
    id: string;
    name: string;
    count: number;
  } | null>(null);
  const [reportingGear, setReportingGear] = useState<ClosetItem | null>(null);
  const [failedImages, setFailedImages] = useState<Set<string>>(
    () => new Set(),
  );
  if (sourceItems !== initialItems) {
    setGeneration(generation + 1);
    setSourceItems(initialItems);
    setItems(initialItems);
    setCursor(nextCursor);
    setTotal(initialTotal); setCounts(initialCounts);
    setQuery(initialQuery); setCategory(initialCategory);
    setLoadedFilter(JSON.stringify([initialQuery.trim(), initialCategory]));
    setSnapshots(new Map(initialItems.map(item => [item.id, item])));
    setLoading(false);
    setDenied(false);
    setPageError("");
    setSelectedIds((previous) =>
      previous.filter((id) =>
        initialItems.some((item) => item.id === id && canPack(item)),
      ),
    );
    setChoosingTrip(false);
    setAdded(null);
    setReportingGear(null);
  }
  const sourceGeneration = useRef(generation);
  const filterKey = JSON.stringify([query.trim(), category]);
  const filterRevision = useRef(filterKey);
  const synchronizeSourceFilter = useEffectEvent(() => {
    filterRevision.current = filterKey;
  });
  useEffect(() => {
    sourceGeneration.current = generation;
    synchronizeSourceFilter();
  }, [generation]);
  function changeFilters(nextQuery: string, nextCategory: string) {
    filterRevision.current = JSON.stringify([nextQuery.trim(), nextCategory]);
    request.current++; busy.current = null;
    setLoading(false); setPageError(""); setQuery(nextQuery); setCategory(nextCategory);
  }
  const filtersPending = serverSearch && filterKey !== loadedFilter;
  const loadFiltered = useEffectEvent(() => { void loadMore(true); });
  useEffect(() => {
    if (!serverSearch || !profile.id || denied || filterKey === loadedFilter) return;
    request.current++; busy.current = null;
    const timer = setTimeout(() => { loadFiltered(); }, 300);
    return () => clearTimeout(timer);
  }, [filterKey, serverSearch, profile.id, denied, loadedFilter]);
  async function loadMore(reset = false) {
    if (
      !profile.id ||
      (!reset && !cursor) ||
      busy.current?.generation === generation ||
      denied
    )
      return;
    const version = ++request.current;
    const source = generation;
    busy.current = { generation: source, request: version };
    setLoading(true);
    setPageError("");
    try {
      const requestedFilter = filterKey;
      const result = serverSearch ? await getFriendClosetPage(profile.id, reset ? undefined : cursor || undefined, { query: query.trim(), category }) : await getFriendClosetPage(profile.id, cursor || undefined);
      if (requestedFilter !== filterRevision.current) return;
      if (
        !mounted.current ||
        version !== request.current ||
        source !== sourceGeneration.current
      )
        return;
      if (!result.success) {
        if (
          "code" in result &&
          ["FORBIDDEN", "NOT_FOUND", "UNAUTHENTICATED"].includes(
            String(result.code),
          )
        ) {
          setDenied(true);
          setItems([]);
          setCursor(null);
          setSelectedIds([]); setSnapshots(new Map()); setTotal(0); setCounts([]);
          setChoosingTrip(false);
          setAdded(null);
          setReportingGear(null);
        }
        setPageError(result.error || "Could not load more gear. Try again.");
        return;
      }
      setSnapshots(previous => new Map([...(reset ? [...previous].filter(([id]) => selectedIds.includes(id)) : previous), ...result.data.map(item => [item.id, item] as const)]));
      for (const item of result.data) { if (!canPack(item)) setSelectedIds(previous => previous.filter(id => id !== item.id)); }
      if (serverSearch && "total" in result) setTotal(result.total);
      if (serverSearch && "categoryCounts" in result) setCounts(result.categoryCounts);
      setLoadedFilter(requestedFilter);
      setItems((previous) => {
        if (reset) return result.data;
        const incoming = new Map(result.data.map((item) => [item.id, item]));
        const ids = new Set(previous.map((item) => item.id));
        return [
          ...previous.map((item) => incoming.get(item.id) || item),
          ...result.data.filter((item) => !ids.has(item.id)),
        ];
      });
      setCursor(result.nextCursor);
    } catch {
      if (
        mounted.current &&
        version === request.current &&
        source === sourceGeneration.current
      )
        setPageError("Could not load more gear. Try again.");
    } finally {
      if (
        busy.current?.request === version &&
        busy.current.generation === source
      ) {
        busy.current = null;
        if (mounted.current && source === sourceGeneration.current)
          setLoading(false);
      }
    }
  }
  const name = profile.fullName || profile.username;
  const canChoose =
    !denied && !!viewerId && !!profile.id && viewerId !== profile.id;
  const categories = counts ? counts.map(item => [item.id || "uncategorized", item.name]) : Array.from(
    new Map(
      items.map((item) => [
        item.category?.id || "uncategorized",
        item.category?.name || "Uncategorized",
      ]),
    ).entries(),
  ).sort((a, b) => a[1].localeCompare(b[1]));
  const searched = filterGear(items, query, "", "name");
  const visible: FriendClosetItem[] = filtersPending ? [] : serverSearch ? items : filterGear(items, query, category, "name");
  const selected = [...snapshots.values()].filter(
    (item) => selectedIds.includes(item.id) && canPack(item),
  );
  const pickerVisible = choosingTrip && canChoose && selected.length > 0;
  const measuredWeight = selected.reduce(
    (sum, item) => sum + (item.weightGrams ?? 0),
    0,
  );
  const missingWeights = selected.filter(
    (item) => item.weightGrams === null,
  ).length;
  const planHref = profile.id
    ? `/dashboard/trips?create=true&friend=${encodeURIComponent(profile.id)}`
    : "/dashboard/trips";

  function toggle(itemId: string) {
    if (
      !canChoose ||
      pickerVisible ||
      !items.some((item) => item.id === itemId && canPack(item))
    )
      return;
    setChoosingTrip(false);
    setAdded(null);
    setSelectedIds((previous) =>
      previous.includes(itemId)
        ? previous.filter((id) => id !== itemId)
        : selected.length < 100
          ? [...previous, itemId]
          : previous,
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-7 pb-8">
      <Link
        href="/dashboard/social"
        className="inline-block py-2 text-sm text-neutral-500 hover:text-emerald-700"
      >
        Friends’ closets
      </Link>
      <header className="flex flex-wrap items-center gap-4 border-b border-neutral-200 pb-7 dark:border-neutral-800">
        <SocialAvatar src={profile.avatarUrl} name={name} size="xl" />
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-xs text-neutral-500">@{profile.username}</p>
          <h1 className="font-heading text-3xl font-medium tracking-tight">
            {name}’s closet
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            {total ?? items.length} {query.trim() || category ? "matching " : ""}{(total ?? items.length) === 1 ? "item" : "items"}
            {categories.length
              ? ` · ${categories.length} ${categories.length === 1 ? "category" : "categories"}`
              : ""}
          </p>
        </div>
        {!denied && (
          <Link href={planHref} className="secondary-button">
            Plan a trip together
          </Link>
        )}
      </header>

      {added && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 p-4 text-sm dark:bg-emerald-950"
        >
          <p>
            {added.count === 0
              ? "Your selected gear is already on"
              : `${added.count} ${added.count === 1 ? "item added" : "items added"} to`}{" "}
            {added.name}.
          </p>
          <Link
            href={`/dashboard/trips/${added.id}`}
            className="font-medium text-emerald-800 underline dark:text-emerald-300"
          >
            Open trip
          </Link>
        </div>
      )}

      {!denied && (
        <section aria-label="Browse closet" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="w-full sm:max-w-sm">
              <span className="sr-only">Search closet</span>
              <input
                type="search"
                value={query}
                onChange={(event) => changeFilters(event.target.value, category)}
                placeholder="Search gear, brands or categories"
                className="field"
              />
            </label>
            <p className="text-xs text-neutral-500" aria-live="polite">
              {filtersPending ? (pageError ? "Search unavailable" : "Searching…") : `${total ?? visible.length} ${(total ?? visible.length) === 1 ? "item" : "items"}`}
              {query || category ? " found" : ""}
            </p>
          </div>
          <div
            aria-label="Filter closet by category"
            className="flex gap-2 overflow-x-auto pb-2"
          >
            {[["", "All gear"], ...categories].map(([id, label]) => {
              const count = counts ? (id ? counts.find(item => (item.id || "uncategorized") === id)?.count || 0 : counts.reduce((sum,item) => sum + item.count,0)) : id
                ? searched.filter(
                    (item) => (item.category?.id || "uncategorized") === id,
                  ).length
                : searched.length;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={category === id}
                  onClick={() => changeFilters(query, id)}
                  className={`min-h-11 shrink-0 rounded-full border px-4 text-sm ${category === id ? "border-emerald-900 bg-emerald-900 text-white dark:border-emerald-700 dark:bg-emerald-800" : "border-neutral-200 text-neutral-600 hover:border-emerald-700 dark:border-neutral-700 dark:text-neutral-300"}`}
                >
                  {label}
                  <span className="ml-2 text-xs opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
          {canChoose && (
            <p className="text-xs text-neutral-500">
              Select gear for a trip you’ve both joined. {name} confirms what
              they can bring.
            </p>
          )}
        </section>
      )}

      {pageError && (
        <p role="alert" className="text-sm text-red-700">
          {pageError}
        </p>
      )}
      {denied ? null : filtersPending ? <p role="status" className="py-10 text-sm text-neutral-500">{pageError ? "Search unavailable. Try again." : "Searching closet…"}</p> : !items.length && !query && !category ? (
        <div className="rounded-2xl bg-[#f1f3ed] px-6 py-12 dark:bg-neutral-900">
          <h2 className="font-heading text-xl font-medium">
            The closet is still empty.
          </h2>
          <p className="mt-2 text-sm text-neutral-500">
            {name} hasn’t added gear yet. You can still plan a trip together.
          </p>
        </div>
      ) : !visible.length ? (
        <div className="py-10">
          <p className="text-sm text-neutral-500">No matching gear.</p>
          <button
            type="button"
            onClick={() => {
              changeFilters("", "");
            }}
            className="mt-3 min-h-11 text-sm font-medium text-emerald-800 dark:text-emerald-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 xl:grid-cols-4">
          {visible.map((item) => {
            const unavailable = !canPack(item);
            const checked = selected.some(
              (selectedItem) => selectedItem.id === item.id,
            );
            const uploadedImage =
              item.imageUrl && !failedImages.has(item.imageUrl)
                ? item.imageUrl
                : null;
            const categoryImage = getCategoryDefaultImage(item.category?.name);
            const exampleImage =
              categoryImage === getCategoryDefaultImage()
                ? getCategoryDefaultImage(item.name)
                : categoryImage;
            const image = uploadedImage || exampleImage;
            const contents = (
              <>
                <div
                  className={`relative aspect-square overflow-hidden rounded-xl bg-[#f1f3ed] ring-2 ring-offset-2 transition-shadow focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-emerald-700 dark:bg-neutral-900 dark:ring-offset-neutral-950 ${checked ? "ring-emerald-700" : "ring-transparent"}`}
                >
                  {!failedImages.has(image) ? (
                    <Image
                      src={image}
                      alt={
                        uploadedImage
                          ? item.name
                          : `${item.category?.name || "Gear"} example image`
                      }
                      width={600}
                      height={600}
                      sizes={FRIEND_CLOSET_IMAGE_SIZES}
                      unoptimized={!canOptimizeImage(image)}
                      onError={() => {
                        setFailedImages(
                          (previous) => new Set([...previous, image]),
                        );
                      }}
                      className={`h-full w-full ${uploadedImage ? "object-cover" : "object-contain p-4"}`}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                      Photo unavailable
                    </div>
                  )}
                  {!uploadedImage && !failedImages.has(image) && (
                    <span className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-1 text-[10px] text-neutral-600">
                      Category image
                    </span>
                  )}
                  {canChoose && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.name}`}
                      checked={checked}
                      disabled={
                        pickerVisible ||
                        unavailable ||
                        (!checked && selected.length >= 100)
                      }
                      onChange={() => toggle(item.id)}
                      className="absolute right-3 top-3 h-5 w-5 accent-emerald-800"
                    />
                  )}
                </div>
                <div className="pt-4">
                  <h2 className="break-words text-sm font-semibold leading-5">
                    {item.name}
                  </h2>
                  {item.brand && (
                    <p className="mt-1 break-words text-xs text-neutral-500">
                      {item.brand}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-neutral-500">
                    {item.weightGrams === null
                      ? "Weight not listed"
                      : formatWeight(item.weightGrams)}{" "}
                    · {item.condition.toLowerCase().replaceAll("_", " ")}
                  </p>
                  {item.marketplaceStatus &&
                    item.marketplaceStatus !== "WITHDRAWN" && (
                      <p className="mt-2 text-xs text-neutral-500">
                        {item.marketplaceStatus === "SOLD"
                          ? "Sold"
                          : item.marketplaceStatus === "RESERVED"
                            ? "Reserved in marketplace"
                            : "Listed for sale"}{" "}
                        · unavailable for trips
                      </p>
                    )}
                </div>
              </>
            );
            return (
              <article key={item.id} className="min-w-0">
                {canChoose ? (
                  <label
                    className={`block ${unavailable ? "cursor-default" : "cursor-pointer"}`}
                  >
                    {contents}
                  </label>
                ) : (
                  contents
                )}
                <details className="mt-2 text-xs text-neutral-500">
                  <summary
                    aria-label={`Options for ${item.name}`}
                    className="min-h-10 cursor-pointer py-2"
                  >
                    Options
                  </summary>
                  <button
                    type="button"
                    className="min-h-11 text-neutral-600 dark:text-neutral-300"
                    onClick={(event) => {
                      setReportingGear(item);
                      event.currentTarget
                        .closest("details")
                        ?.removeAttribute("open");
                    }}
                  >
                    Report gear
                  </button>
                </details>
              </article>
            );
          })}
        </div>
      )}

      {(cursor || (serverSearch && pageError)) && !denied && (
        <div className="space-y-2">
          <p className="text-xs text-neutral-500">
            {serverSearch ? (filtersPending ? (pageError ? "Retry this closet search." : "Searching the closet…") : `${items.length} of ${total} matching items loaded.`) : "Search and filters apply to loaded gear."}
          </p>
          <button
            className="secondary-button"
            disabled={loading || pickerVisible || (filtersPending && !pageError)}
            onClick={() => void loadMore(filtersPending)}
          >
            {loading
              ? "Loading…"
              : pageError
                ? "Try loading more gear again"
                : "Load more gear"}
          </button>
        </div>
      )}
      {!!selected.length && canChoose && (
        <section
          aria-label="Selected gear"
          className="sticky bottom-24 z-20 space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 md:bottom-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">
                {selected.length} {selected.length === 1 ? "item" : "items"}{" "}
                selected
              </p>
              <p className="mt-1 break-words text-xs text-neutral-500">
                {missingWeights === selected.length
                  ? "Weights not listed"
                  : `${formatWeight(measuredWeight)}${missingWeights ? " known weight" : " total"}`}
                {missingWeights && missingWeights < selected.length
                  ? ` · ${missingWeights} ${missingWeights === 1 ? "weight" : "weights"} missing`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                className="min-h-11 text-sm text-neutral-500"
                onClick={() => setSelectedIds([])}
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setChoosingTrip(true)}
                className="primary-button"
              >
                Add to a trip
              </button>
            </div>
          </div>
          <details className="border-t border-neutral-100 pt-2 dark:border-neutral-800">
            <summary className="min-h-10 cursor-pointer py-2 text-xs text-neutral-500">
              Review selected gear
            </summary>
            <ul className="max-h-52 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800">
              {selected.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{item.name}</p>
                    <p className="mt-1 break-words text-xs text-neutral-500">
                      {item.weightGrams === null
                        ? "Weight not listed"
                        : formatWeight(item.weightGrams)}{" "}
                      · {item.condition.toLowerCase().replaceAll("_", " ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name} from selection`}
                    onClick={() => toggle(item.id)}
                    className="min-h-11 text-xs text-neutral-500"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </details>
          {selected.length >= 100 && (
            <p className="text-xs text-neutral-500">
              Add up to 100 items at a time.
            </p>
          )}
        </section>
      )}

      {profile.id && (
        <UserSafetyControls
          key={profile.id}
          userId={profile.id}
          name={name}
          onChanged={(blocked) => {
            if (blocked) {
              request.current++;
              setDenied(true);
              setItems([]);
              setCursor(null);
              setSelectedIds([]);
              setChoosingTrip(false);
              setAdded(null);
              setReportingGear(null);
              setPageError("This closet is unavailable.");
            }
          }}
        />
      )}
      {reportingGear && (
        <ReportDialog
          key={reportingGear.id}
          open
          onClose={() => setReportingGear(null)}
          targetType="GEAR_ITEM"
          targetId={reportingGear.id}
          targetLabel={reportingGear.name}
        />
      )}
      {pickerVisible && (
        <ClosetTripPicker
          viewerId={viewerId!}
          ownerId={profile.id!}
          ownerName={name}
          gearIds={selected.map((item) => item.id)}
          onClose={() => setChoosingTrip(false)}
          onAdded={(result) => {
            setChoosingTrip(false);
            setSelectedIds([]);
            setAdded(result);
          }}
        />
      )}
    </div>
  );
}
