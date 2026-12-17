"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Backpack, Download, Plus, Search } from "lucide-react";
import { GearGrid } from "@/components/gear/GearGrid";
import { Modal } from "@/components/ui/Modal";
import { GearForm } from "@/components/gear/GearForm";
import Link from "next/link";
import {
  ClosetItem,
  GearSort,
  filterGear,
  formatWeight,
  gearToCsv,
} from "@/lib/gear";

interface GearClosetViewProps {
  initialItems: ClosetItem[];
  userId: string;
}

export function GearClosetView({ initialItems, userId }: GearClosetViewProps) {
  return (
    <GearClosetSession
      key={userId}
      initialItems={initialItems}
      userId={userId}
    />
  );
}

function GearClosetSession({ initialItems, userId }: GearClosetViewProps) {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ClosetItem | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<GearSort>("name");
  const [denied, setDenied] = useState(false);
  const router = useRouter();
  const formBusy = useRef(false);
  const categories = Array.from(
    new Map(
      initialItems.map((item) => [
        item.category?.id ?? "uncategorized",
        item.category?.name ?? "Uncategorized",
      ]),
    ).entries(),
  ).sort((a, b) => a[1].localeCompare(b[1]));
  const items = filterGear(initialItems, query, category, sort);
  const totalWeight = initialItems.reduce(
    (sum, item) => sum + (item.weightGrams ?? 0),
    0,
  );

  const handleEdit = (item: ClosetItem | null) => {
    setEditingItem(item);
    setIsAddModalOpen(true);
  };
  const handleClose = () => {
    if (formBusy.current) return;
    setIsAddModalOpen(false);
    setEditingItem(null);
  };
  const handleSuccess = () => {
    formBusy.current = false;
    handleClose();
    router.refresh();
  };
  const handleDenied = () => {
    formBusy.current = false;
    setIsAddModalOpen(false);
    setEditingItem(null);
    setQuery("");
    setCategory("");
    setDenied(true);
    router.refresh();
  };
  const clearFilters = () => {
    setQuery("");
    setCategory("");
    setSort("name");
  };
  const exportGear = () => {
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", gearToCsv(items)], {
        type: "text/csv;charset=utf-8;",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "gearpack-closet.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (denied) return <div role="alert" className="space-y-4">
    <h1 className="font-heading text-3xl font-semibold">Gear Closet</h1>
    <p>This gear closet is unavailable. Sign in again to continue.</p>
    <Link href="/login?next=%2Fdashboard%2Fgear" className="secondary-button">Sign in</Link>
  </div>;

  return (
    <div className="space-y-7">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Gear Closet
          </h1>
          {initialItems.length > 0 && (
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              {initialItems.length} items · {formatWeight(totalWeight)} known
              weight
            </p>
          )}
        </div>
        <button
          onClick={() => handleEdit(null)}
          className="primary-button shrink-0"
        >
          <Plus size={17} />
          Add Item
        </button>
      </header>
      {initialItems.some((item) => item.weightGrams === null) && (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {initialItems.filter((item) => item.weightGrams === null).length}{" "}
          {initialItems.filter((item) => item.weightGrams === null).length === 1
            ? "item has"
            : "items have"}{" "}
          no weight yet. Totals include known weights only.
        </p>
      )}
      {initialItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
          <div className="relative min-w-48 flex-1">
            <Search
              size={17}
              className="pointer-events-none absolute left-3 top-3 text-neutral-400"
            />
            <input
              aria-label="Search gear"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, brand, or category"
              className="field pl-10"
            />
          </div>
          <select
            aria-label="Filter by category"
            className="field w-auto"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort gear"
            className="field w-auto"
            value={sort}
            onChange={(event) => setSort(event.target.value as GearSort)}
          >
            <option value="name">Name A–Z</option>
            <option value="heaviest">Heaviest first</option>
            <option value="lightest">Lightest first</option>
          </select>
          <button
            onClick={exportGear}
            disabled={!items.length}
            className="secondary-button"
          >
            <Download size={16} />
            Export CSV
          </button>
        </div>
      )}
      {(query.trim() || category) && (
        <p className="text-xs text-neutral-500" aria-live="polite">
          {items.length} of {initialItems.length} items ·{" "}
          {formatWeight(
            items.reduce((sum, item) => sum + (item.weightGrams ?? 0), 0),
          )}{" "}
          shown
        </p>
      )}
      {items.length === 0 && initialItems.length > 0 ? (
        <div className="py-12 text-center">
          <Search className="mx-auto mb-3 text-neutral-400" size={28} />
          <h2 className="font-heading text-xl font-semibold">
            No matching gear
          </h2>
          <p className="mt-2 text-sm text-neutral-500">
            Try another name, brand, or category.
          </p>
          <button
            onClick={clearFilters}
            className="secondary-button mx-auto mt-5"
          >
            Clear filters
          </button>
        </div>
      ) : initialItems.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-16 text-center">
          <Backpack
            size={40}
            strokeWidth={1.3}
            className="mb-5 text-emerald-700"
          />
          <h2 className="font-heading text-2xl font-semibold">No gear yet</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-neutral-500">
            Add gear to use in your trip packing lists.
          </p>
        </div>
      ) : (
        <GearGrid
          items={items}
          onEdit={handleEdit}
          onSell={(item) =>
            router.push(
              `/dashboard/marketplace/new?gear=${encodeURIComponent(item.id)}`,
            )
          }
        />
      )}
      <Modal
        isOpen={isAddModalOpen}
        onClose={handleClose}
        title={editingItem ? "Edit gear" : "Add new gear"}
      >
        <GearForm
          onDenied={handleDenied}
          onBusyChange={(busy) => {
            formBusy.current = busy;
          }}
          userId={userId}
          onSuccess={handleSuccess}
          initialData={
            editingItem
              ? { ...editingItem, categoryId: editingItem.category?.id ?? "" }
              : undefined
          }
        />
      </Modal>
    </div>
  );
}
