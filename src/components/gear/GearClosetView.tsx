"use client";

import { publicAsset } from "@/lib/public-assets";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Backpack, Download, Plus, Search, Weight, Layers } from "lucide-react";
import { PageBanner } from "@/components/layout/PageBanner";
import { GearGrid } from "@/components/gear/GearGrid";
import { Modal } from "@/components/ui/Modal";
import { GearForm } from "@/components/gear/GearForm";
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
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ClosetItem | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<GearSort>("name");
  const router = useRouter();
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
    setIsAddModalOpen(false);
    setEditingItem(null);
  };
  const handleSuccess = () => {
    handleClose();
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

  return (
    <div className="space-y-7">
      <PageBanner
        title="Gear Closet"
        description="Inventory your equipment, track weights, and organize your pack."
        image={publicAsset("/header4.jpg")}
      >
        <button
          onClick={() => handleEdit(null)}
          className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100"
        >
          <Plus size={17} />
          Add Item
        </button>
      </PageBanner>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: "Items in your closet",
            value: initialItems.length,
            icon: Backpack,
          },
          {
            label: "Total inventory weight",
            value: formatWeight(totalWeight),
            icon: Weight,
          },
          { label: "Gear categories", value: categories.length, icon: Layers },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="surface flex items-center gap-4 p-5">
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
              <Icon size={20} />
            </div>
            <div>
              <p className="font-heading text-2xl font-semibold">{value}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {label}
              </p>
            </div>
          </div>
        ))}
      </div>
      {initialItems.some((item) => item.weightGrams === null) && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {initialItems.filter((item) => item.weightGrams === null).length}{" "}
          item(s) have no weight yet. Totals include known weights only.
        </p>
      )}
      {initialItems.length > 0 && (
        <div className="surface flex flex-wrap items-center gap-3 p-4">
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
      {initialItems.length > 0 && (
        <p className="text-xs text-neutral-500" aria-live="polite">
          {items.length} of {initialItems.length} items ·{" "}
          {formatWeight(
            items.reduce((sum, item) => sum + (item.weightGrams ?? 0), 0),
          )}{" "}
          shown
        </p>
      )}
      {items.length === 0 && initialItems.length > 0 ? (
        <div className="surface p-12 text-center">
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
        <div className="surface flex flex-col items-center px-6 py-16 text-center">
          <Backpack
            size={40}
            strokeWidth={1.3}
            className="mb-5 text-emerald-700"
          />
          <h2 className="font-heading text-2xl font-semibold">
            Your gear closet starts here.
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-neutral-500">
            Add your pack, tent, or favorite layer. Your closet will be ready to
            use when you plan a trip.
          </p>
          <button
            onClick={() => handleEdit(null)}
            className="primary-button mt-6"
          >
            <Plus size={16} />
            Add your first item
          </button>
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
