"use client";

import { useState, useTransition, useEffect, useRef, useCallback } from "react";
import {
  createGearItem,
  updateGearItem,
  deleteGearItem,
  discardGearUploads,
} from "@/app/actions/gear";
import { getCategories } from "@/app/actions/categories";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { OUTDOOR_BRANDS } from "@/lib/constants/brands";
import type { GearItemData, CategoryData } from "@/types/gear";
import { discardQueuedUploads } from "@/lib/upload-cleanup";
import Link from "next/link";

interface GearFormProps {
  userId: string;
  onSuccess: () => void;
  initialData?: GearItemData;
  onBusyChange?: (busy: boolean) => void;
  onDenied?: () => void;
}

export function GearForm(props: GearFormProps) {
  return (
    <GearFormSession
      key={JSON.stringify([props.userId, props.initialData?.id])}
      {...props}
    />
  );
}

function GearFormSession({
  userId,
  onSuccess,
  initialData,
  onBusyChange,
  onDenied,
}: GearFormProps) {
  const [isPending, startTransition] = useTransition();
  const [categories, setCategories] = useState<CategoryData[]>([]);
  const [categoryError, setCategoryError] = useState("");
  const [categoryRequest, setCategoryRequest] = useState(0);

  // Form State (initialized from props if available)
  const [name, setName] = useState(initialData?.name || "");
  const [brand, setBrand] = useState(initialData?.brand || "");
  const [weight, setWeight] = useState(
    initialData?.weightGrams?.toString() || "",
  );
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || "");
  const [condition, setCondition] = useState(initialData?.condition || "GOOD");
  const [imageUrl, setImageUrl] = useState<string | null>(
    initialData?.imageUrl || null,
  );

  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const handleDenied = (result: object) => {
    if (!("code" in result) || (result.code !== "UNAUTHENTICATED" && result.code !== "FORBIDDEN")) return false;
    setDenied(true);
    onDenied?.();
    return true;
  };
  const [isImageUploading, setIsImageUploading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const previousDeleteConfirm = useRef(showDeleteConfirm);
  useEffect(() => {
    if (previousDeleteConfirm.current === showDeleteConfirm) return;
    previousDeleteConfirm.current = showDeleteConfirm;
    (showDeleteConfirm ? cancelDelete : deleteTrigger).current?.focus();
  }, [showDeleteConfirm]);
  const sessionUploads = useRef(new Map<string, string>());
  const retainedUploads = useRef(new Set<string>());
  // A lost save response may still have committed. Never discard that image.
  const uncertainUploads = useRef(new Set<string>());
  const mounted = useRef(true);
  const saving = useRef(false);
  const discardDrafts = useCallback(
    async (urls?: string[]) => {
      const candidates = [...sessionUploads.current].filter(
        ([url]) =>
          (!urls || urls.includes(url)) &&
          !retainedUploads.current.has(url) &&
          !uncertainUploads.current.has(url),
      );
      try {
        const success = await discardQueuedUploads(
          userId,
          candidates.map(([, path]) => path),
          discardGearUploads,
        );
        if (success)
          candidates.forEach(([url]) => sessionUploads.current.delete(url));
        else console.error("Could not discard unused draft gear images");
      } catch {
        console.error("Could not discard unused draft gear images");
      }
    },
    [userId],
  );
  useEffect(() => {
    mounted.current = true;
    void discardDrafts([]);
    return () => {
      mounted.current = false;
      void discardDrafts();
    };
  }, [discardDrafts]);
  const uploaded = (url: string) => {
    if (!mounted.current) return;
    setImageUrl(url);
    void discardDrafts(
      [...sessionUploads.current.keys()].filter(
        (candidate) => candidate !== url,
      ),
    );
  };

  useEffect(() => {
    let active = true;
    getCategories()
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setCategories(res.data);
          setCategoryError("");
        } else setCategoryError("Could not load categories. Please try again.");
      })
      .catch(() => {
        if (active)
          setCategoryError("Could not load categories. Please try again.");
      });
    return () => {
      active = false;
    };
  }, [categoryRequest]);

  const handleDeleteClick = () => {
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!initialData || saving.current) return;
    saving.current = true;
    onBusyChange?.(true);

    startTransition(async () => {
      try {
        setError("");
        const res = await deleteGearItem(initialData.id, userId);
        if (!mounted.current) return;
        if (handleDenied(res)) return;
        if (res.success) {
          onSuccess();
        } else {
          setError(res.error || "Failed to delete item");
        }
      } catch {
        if (mounted.current)
          setError("Could not save your changes. Please try again.");
      } finally {
        saving.current = false;
        if (mounted.current) onBusyChange?.(false);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving.current || isImageUploading) return;
    saving.current = true;
    onBusyChange?.(true);
    const savingImage = imageUrl;
    if (savingImage && sessionUploads.current.has(savingImage))
      uncertainUploads.current.add(savingImage);
    setError("");

    startTransition(async () => {
      try {
        let res;

        const payload = {
          name: name.trim(),
          brand: brand.trim(),
          weightGrams: weight ? Number(weight) : undefined,
          categoryId,
          condition,
          imageUrl: imageUrl || undefined,
        };

        if (initialData) {
          res = await updateGearItem(initialData.id, userId, payload);
        } else {
          res = await createGearItem(userId, payload);
        }

        if (res.success) {
          if (savingImage) {
            retainedUploads.current.add(savingImage);
            uncertainUploads.current.delete(savingImage);
          }
          if (!mounted.current) return;
          // Reset and close
          setName("");
          setBrand("");
          setWeight("");
          setCategoryId("");
          setImageUrl(null);
          onSuccess();
        } else {
          if (savingImage) uncertainUploads.current.delete(savingImage);
          if (!mounted.current) {
            void discardDrafts();
            return;
          }
          if (handleDenied(res)) return;
          setError(res.error || "Failed to save item");
        }
      } catch {
        if (mounted.current)
          setError("Could not save your changes. Please try again.");
      } finally {
        saving.current = false;
        if (mounted.current) onBusyChange?.(false);
      }
    });
  };

  if (denied) return <div role="alert" className="space-y-3">
    <p>This gear closet is unavailable. Sign in again to continue.</p>
    <Link href="/login?next=%2Fdashboard%2Fgear" className="secondary-button">Sign in</Link>
  </div>;

  if (showDeleteConfirm) {
    return (
      <div className="space-y-4 py-4">
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex flex-col items-center justify-center text-center space-y-3 p-4 bg-red-50 rounded-xl border border-red-100 dark:bg-red-900/10 dark:border-red-900/30">
          <div className="h-12 w-12 rounded-full bg-red-100 flex items-center justify-center text-red-600 dark:bg-red-900/40 dark:text-red-400">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18" />
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              <line x1="10" x2="10" y1="11" y2="17" />
              <line x1="14" x2="14" y1="11" y2="17" />
            </svg>
          </div>
          <div>
            <h3 className="text-lg font-bold text-red-900 dark:text-red-400">
              Delete &quot;{initialData?.name}&quot;?
            </h3>
            <p className="text-sm text-red-700/80 dark:text-red-400/80 mt-1">
              This action cannot be undone. Are you sure?
            </p>
          </div>
        </div>

        <div className="flex gap-3">
          <button
            ref={cancelDelete}
            type="button"
            disabled={isPending}
            onClick={() => setShowDeleteConfirm(false)}
            className="flex-1 rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            disabled={isPending || isImageUploading}
            className="flex-1 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {isPending ? "Deleting..." : "Yes, Delete"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {categoryError && (
        <div>
          <p role="alert" className="text-sm text-red-700">
            {categoryError}
          </p>
          <button
            type="button"
            className="secondary-button mt-3"
            disabled={isPending}
            onClick={() => {
              setCategoryError("");
              setCategoryRequest((value) => value + 1);
            }}
          >
            Retry loading categories
          </button>
        </div>
      )}
      <fieldset disabled={isPending} className="space-y-4">
        <div className="flex justify-center pb-2">
          <ImageUpload
            onUploadComplete={uploaded}
            onUploadCreated={({ path, url }) => {
              sessionUploads.current.set(url, path);
              if (!mounted.current) void discardDrafts([url]);
            }}
            initialUrl={initialData?.imageUrl}
            onUploadingChange={(busy) => {
              if (!mounted.current) return;
              setIsImageUploading(busy);
              onBusyChange?.(busy || saving.current);
            }}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="gear-name" className="text-sm font-medium">
            Item Name
          </label>
          <input
            id="gear-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900"
            placeholder="e.g. Zpacks Duplex"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="gear-brand" className="text-sm font-medium">
              Brand
            </label>
            <input
              id="gear-brand"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              list="brand-suggestions"
              className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-neutral-700 dark:bg-neutral-900"
              placeholder="e.g. Zpacks"
            />
            <datalist id="brand-suggestions">
              {OUTDOOR_BRANDS.map((brand) => (
                <option key={brand} value={brand} />
              ))}
            </datalist>
          </div>
          <div className="space-y-2">
            <label htmlFor="gear-weight" className="text-sm font-medium">
              Weight (g)
            </label>
            <input
              id="gear-weight"
              type="number"
              step="1"
              min="0"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-neutral-700 dark:bg-neutral-900"
              placeholder="e.g. 550"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="gear-category" className="text-sm font-medium">
            Category
          </label>
          <select
            id="gear-category"
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-neutral-700 dark:bg-neutral-900"
          >
            <option value="">Select a category</option>
            {categories.map((parent) => (
              <optgroup key={parent.id} label={parent.name}>
                {(parent.children?.length ? parent.children : [parent]).map(
                  (child) => (
                    <option key={child.id} value={child.id}>
                      {child.name}
                    </option>
                  ),
                )}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">Condition</label>
          <div className="flex gap-2">
            {["NEW", "GOOD", "FAIR", "POOR"].map((c) => (
              <button
                key={c}
                aria-pressed={condition === c}
                type="button"
                onClick={() => setCondition(c)}
                className={`rounded-md px-3 py-1 text-xs font-medium border ${condition === c ? "bg-emerald-100 border-emerald-500 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400" : "bg-white border-neutral-200 text-neutral-600 dark:bg-neutral-900 dark:border-neutral-800"}`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          {initialData && (
            <button
              ref={deleteTrigger}
              type="button"
              onClick={handleDeleteClick}
              disabled={isPending || isImageUploading}
              className="flex-1 rounded-md border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/30 dark:bg-red-900/10 dark:text-red-400 dark:hover:bg-red-900/20"
            >
              Delete
            </button>
          )}
          <button
            type="submit"
            disabled={isPending || isImageUploading}
            className="flex-1 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {isPending
              ? "Saving..."
              : initialData
                ? "Save Changes"
                : "Add to Closet"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
