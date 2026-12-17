"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { publicAsset } from "@/lib/public-assets";

import {
  getDemoSessionSnapshot,
  getServerDemoSessionSnapshot,
  readDemoSession,
  subscribeDemoSession,
  updateDemoSession,
} from "@/lib/demo-session";

const sampleListings = [
  {
    id: "tent",
    title: "Two-person tent",
    price: 85,
    image: "/categories/tent.webp",
    area: "Toronto",
    seller: "Alex",
    condition: "Good",
    description: "Lightly used. Includes the fly, poles, and stakes.",
  },
  {
    id: "backpack",
    title: "Weekend backpack",
    price: 55,
    image: "/categories/bagpack.png",
    area: "North York",
    seller: "Sam",
    condition: "Good",
    description:
      "Comfortable overnight pack with a rain cover. Some trail wear.",
  },
  {
    id: "stove",
    title: "Pocket stove",
    price: 20,
    image: "/categories/stove.webp",
    area: "Toronto",
    seller: "Riley",
    condition: "Good",
    description: "Compact camping stove. Fuel is not included.",
  },
  {
    id: "sleeping-bag",
    title: "Sleeping bag",
    price: 65,
    image: "/categories/sleepingbag.webp",
    area: "Scarborough",
    seller: "Jordan",
    condition: "Good",
    description: "Clean, lightly used sleeping bag with a stuff sack.",
  },
];

export function DemoMarketplace({
  onChat,
}: {
  onChat: (seller: string, item: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const previousSelection = useRef(selectedId);
  const allListings = useRef<HTMLButtonElement>(null);
  const listingCards = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (previousSelection.current === selectedId) return;
    const prior = previousSelection.current;
    previousSelection.current = selectedId;
    if (selectedId) allListings.current?.focus();
    else if (prior) listingCards.current.get(prior)?.focus();
  }, [selectedId]);
  const sessionRaw = useSyncExternalStore(
    subscribeDemoSession,
    getDemoSessionSnapshot,
    getServerDemoSessionSnapshot,
  );
  const reservations = useMemo(
    () => readDemoSession(sessionRaw).reservations,
    [sessionRaw],
  );
  const [notice, setNotice] = useState("");
  const selected = sampleListings.find((item) => item.id === selectedId);

  function openListing(id: string | null) {
    setSelectedId(id);
    setNotice("");
  }

  function toggleReservation() {
    if (!selected) return;
    const reserved = !reservations[selected.id as keyof typeof reservations];
    updateDemoSession((current) => ({
      ...current,
      reservations: { ...current.reservations, [selected.id]: reserved },
    }));
    setNotice(
      reserved ? "Reserved in this demo." : "Demo reservation cancelled.",
    );
  }

  return (
    <section aria-label="Demo marketplace">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <p className="py-2 text-sm text-neutral-500">
          Sample listings · local pickup
        </p>
        <Link
          href="/marketplace"
          className="py-2 text-sm font-medium text-[#36523b] hover:underline dark:text-emerald-400"
        >
          Live marketplace
        </Link>
      </div>

      {selected ? (
        <>
          <button
            ref={allListings}
            type="button"
            onClick={() => openListing(null)}
            className="mb-6 min-h-10 text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            All listings
          </button>
          <div className="grid max-w-4xl gap-8 md:grid-cols-2">
            <div className="relative aspect-square rounded-xl bg-white dark:bg-neutral-900">
              <Image
                src={publicAsset(selected.image)}
                alt={selected.title}
                fill
                sizes="(min-width:768px) 35vw, 90vw"
                className="object-contain p-8"
              />
            </div>
            <div>
              <p className="mb-3 text-xs text-neutral-500">
                {reservations[selected.id as keyof typeof reservations]
                  ? "Reserved by you"
                  : "Available"}
              </p>
              <h3 className="font-heading text-2xl font-semibold">
                {selected.title}
              </h3>
              <p className="mt-3 text-xl font-medium">
                ${selected.price}{" "}
                <span className="text-sm text-neutral-500">CAD</span>
              </p>
              <p className="mt-3 text-sm text-neutral-500">
                {selected.condition} · {selected.area}
              </p>
              <p className="mt-6 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                {selected.description}
              </p>
              <p className="mt-4 text-xs text-neutral-500">
                {selected.seller} · Sample seller
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={toggleReservation}
                  className={
                    reservations[selected.id as keyof typeof reservations]
                      ? "secondary-button"
                      : "primary-button"
                  }
                >
                  {reservations[selected.id as keyof typeof reservations]
                    ? "Cancel reservation"
                    : "Reserve item"}
                </button>
                <button
                  type="button"
                  onClick={() => onChat(selected.seller, selected.title)}
                  className="min-h-10 text-sm font-medium text-[#36523b] hover:underline dark:text-emerald-400"
                >
                  Contact seller
                </button>
              </div>
              <p
                role="status"
                className="mt-3 min-h-5 text-xs text-neutral-500"
              >
                {notice}
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-4">
          {sampleListings.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Open ${item.title}`}
              ref={node => {
                if (node) listingCards.current.set(item.id, node);
                else listingCards.current.delete(item.id);
              }}
              onClick={() => openListing(item.id)}
              className="group min-w-0 text-left"
            >
              <div className="relative aspect-square overflow-hidden rounded-xl bg-white dark:bg-neutral-900">
                <Image
                  src={publicAsset(item.image)}
                  alt=""
                  fill
                  sizes="(min-width:1024px) 20vw, 45vw"
                  className="object-contain p-6 transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <h3 className="mt-4 truncate text-sm font-medium">
                {item.title}
              </h3>
              <p className="mt-1 text-sm">${item.price} CAD</p>
              <p className="mt-1 text-xs text-neutral-500">
                {reservations[item.id as keyof typeof reservations]
                  ? "Reserved by you"
                  : item.area}
              </p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
