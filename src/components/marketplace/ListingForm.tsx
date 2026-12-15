"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createListing } from "@/app/actions/marketplace";
import type { ClosetItem } from "@/lib/gear";

// Parse decimal input as integer cents without floating-point rounding.
export function parseListingPrice(value: string): number | null {
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, decimal = ""] = value.trim().split(".");
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return cents >= 0 && cents <= 10000000 ? cents : null;
}
export function ListingForm({
  items,
  initialGearId = "",
}: {
  items: ClosetItem[];
  initialGearId?: string;
}) {
  const initialItem = items.find((item) => item.id === initialGearId);
  const [gearId, setGearId] = useState(initialItem?.id || "");
  const [title, setTitle] = useState(initialItem?.name || "");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<"CAD" | "USD">("CAD");
  const [pickupArea, setPickupArea] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const router = useRouter();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const cents = parseListingPrice(price);
    if (
      !gearId ||
      !title.trim() ||
      !description.trim() ||
      !pickupArea.trim() ||
      cents === null
    ) {
      setError(
        "Choose an item and complete the listing. Enter a price with at most two decimal places (use 0 for free gear).",
      );
      return;
    }
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const result = await createListing({
        gearId,
        title: title.trim(),
        description: description.trim(),
        priceCents: cents,
        currency,
        pickupArea: pickupArea.trim(),
      });
      if (!result.success || !result.data) {
        setError(
          ("error" in result && result.error) ||
            "Could not publish your listing.",
        );
        return;
      }
      router.push(`/marketplace/${result.data.id}`);
      router.refresh();
    } catch {
      setError(
        "Connection interrupted. Your listing could not be confirmed. Check My listings before trying again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  if (!items.length)
    return (
      <div className="surface p-8">
        <h2 className="font-heading text-xl font-semibold">
          Add gear to your closet first.
        </h2>
        <p className="mt-2 text-sm text-neutral-500">
          Listings start with an item you own. Its photo, condition, and
          category become part of the listing.
        </p>
        <Link href="/dashboard/gear" className="primary-button mt-5">
          Open gear closet
        </Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="surface max-w-2xl space-y-5 p-6">
      <p className="text-sm leading-6 text-neutral-500">
        Your listing is public. Use a city or neighborhood for pickup; share an
        exact address only in private chat. Closet notes are never copied.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <fieldset disabled={pending} className="space-y-5">
        <label className="block text-sm font-medium">
          Closet item
          <select
            required
            value={gearId}
            onChange={(event) => {
              setGearId(event.target.value);
              setTitle(
                items.find((item) => item.id === event.target.value)?.name ||
                  "",
              );
            }}
            className="field mt-1"
          >
            <option value="">Choose your gear</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Listing title
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="field mt-1"
          />
        </label>
        <label className="block text-sm font-medium">
          Description
          <textarea
            required
            minLength={10}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Describe condition, wear, size, and what is included."
            rows={5}
            className="field mt-1"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">
            Price
            <input
              required
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="45.00"
              className="field mt-1"
              aria-describedby="price-help"
            />
          </label>
          <label className="block text-sm font-medium">
            Currency
            <select
              value={currency}
              onChange={(event) =>
                setCurrency(event.target.value as "CAD" | "USD")
              }
              className="field mt-1"
            >
              <option value="CAD">CAD</option>
              <option value="USD">USD</option>
            </select>
          </label>
        </div>
        <p id="price-help" className="text-xs text-neutral-500">
          Use 0 to offer it for free. No platform fee. Payment happens directly
          at pickup.
        </p>
        <label className="block text-sm font-medium">
          Pickup area
          <input
            required
            minLength={2}
            maxLength={80}
            value={pickupArea}
            onChange={(event) => setPickupArea(event.target.value)}
            placeholder="e.g. Toronto, The Annex"
            className="field mt-1"
          />
        </label>
        <p className="text-xs text-neutral-500">
          The photo and gear details are copied from your closet when you
          publish. Updating your closet later will not change this listing.
        </p>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <button disabled={pending} className="primary-button">
          {pending ? "Publishing…" : "Publish listing"}
        </button>
        <Link href="/dashboard/marketplace" className="secondary-button">
          Cancel
        </Link>
      </div>
    </form>
  );
}
