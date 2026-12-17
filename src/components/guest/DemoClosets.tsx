"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { publicAsset } from "@/lib/public-assets";
import { closetGear, type ClosetGear } from "@/lib/demo-closets";
export { closetGear };
export type { ClosetGear };
export function DemoClosets({
  onPlan,
  initialFriend = null,
}: {
  onPlan: (friends: string[]) => void;
  initialFriend?: string | null;
}) {
  const [friend, setFriend] = useState<string | null>(initialFriend);
  const previousFriend = useRef(friend);
  const allFriends = useRef<HTMLButtonElement>(null);
  const friendCards = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (previousFriend.current === friend) return;
    const prior = previousFriend.current;
    previousFriend.current = friend;
    if (friend) allFriends.current?.focus();
    else if (prior) friendCards.current.get(prior)?.focus();
  }, [friend]);
  return (
    <section>
      <div className="mb-7 flex items-center justify-between gap-4">
        <p className="text-sm text-neutral-500">
          {friend ? `${friend}’s closet` : "See what your crew already has."}
        </p>
        {friend && (
          <button
            ref={allFriends}
            onClick={() => setFriend(null)}
            className="text-sm text-neutral-500"
          >
            All friends
          </button>
        )}
      </div>
      {!friend ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {["Alex", "Sam"].map((name) => (
            <button
              key={name}
              ref={node => {
                if (node) friendCards.current.set(name, node);
                else friendCards.current.delete(name);
              }}
              aria-label={`Open ${name}'s closet`}
              onClick={() => setFriend(name)}
              className="flex items-center gap-4 rounded-lg border border-neutral-200 bg-white p-5 text-left hover:border-emerald-400 dark:border-neutral-800 dark:bg-neutral-900"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-[#e8ede4] font-medium text-[#36523b]">
                {name[0]}
              </span>
              <span>
                <span className="block font-heading text-xl font-medium">
                  {name}
                </span>
                <span className="mt-1 block text-xs text-neutral-500">
                  3 items
                </span>
              </span>
              <span className="ml-auto text-xs text-emerald-800 dark:text-emerald-400">
                Open closet
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-3">
            {closetGear
              .filter((item) => item.owner === friend)
              .map((item) => (
                <div key={item.id}>
                  <div className="relative aspect-square rounded-lg bg-white dark:bg-neutral-900">
                    <Image
                      src={publicAsset(item.image)}
                      alt={item.name}
                      fill
                      sizes="(min-width:1024px) 25vw,45vw"
                      className="object-contain p-6"
                    />
                  </div>
                  <h2 className="mt-4 text-sm font-medium">{item.name}</h2>
                  <p className="mt-1 text-xs text-neutral-500">
                    {item.weight} g
                  </p>
                </div>
              ))}
          </div>
          <button
            onClick={() => onPlan([friend])}
            className="primary-button mt-8"
          >
            Plan a trip with {friend}
          </button>
        </>
      )}
    </section>
  );
}
export function DemoTripBuilder({
  onCreate,
  onCancel,
  initialFriends = [],
}: {
  onCreate: (gear: ClosetGear[], friends: string[]) => void;
  onCancel: () => void;
  initialFriends?: string[];
}) {
  const [step, setStep] = useState<"friends" | "gear">("friends");
  const [friends, setFriends] = useState(initialFriends);
  const [items, setItems] = useState<string[]>([]);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    stepHeading.current?.focus();
  }, [step]);
  const available = closetGear.filter((item) => friends.includes(item.owner));
  return (
    <section className="max-w-3xl">
      <div className="mb-7 flex items-center justify-between">
        <h2 ref={stepHeading} tabIndex={-1} className="font-heading text-xl font-medium outline-none">
          {step === "friends" ? "Who’s coming?" : "Choose from their closets"}
        </h2>
        <button onClick={onCancel} className="text-sm text-neutral-500">
          Cancel
        </button>
      </div>
      {step === "friends" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {["Alex", "Sam"].map((name) => (
              <label
                key={name}
                className="flex cursor-pointer items-center gap-4 rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-[#e8ede4] text-[#36523b]">
                  {name[0]}
                </span>
                <span className="flex-1 text-sm font-medium">{name}</span>
                <input
                  type="checkbox"
                  aria-label={`Invite ${name}`}
                  checked={friends.includes(name)}
                  onChange={() => {
                    setFriends((old) =>
                      old.includes(name)
                        ? old.filter((friend) => friend !== name)
                        : [...old, name],
                    );
                    if (friends.includes(name)) setItems(old => old.filter(id =>
                      closetGear.find(item => item.id === id)?.owner !== name));
                  }}
                  className="size-5 accent-emerald-800"
                />
              </label>
            ))}
          </div>
          <button
            disabled={!friends.length}
            onClick={() => setStep("gear")}
            className="primary-button mt-7"
          >
            Browse their gear
          </button>
        </>
      ) : (
        <>
          <p className="mb-5 text-sm text-neutral-500">
            Pick what you need. Ownership stays with your friends.
          </p>
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {available.map((item) => (
              <li key={item.id}>
                <label className="flex cursor-pointer items-center gap-4 py-4">
                  <input
                    type="checkbox"
                    aria-label={`Take ${item.name}`}
                    checked={items.includes(item.id)}
                    onChange={() =>
                      setItems((old) =>
                        old.includes(item.id)
                          ? old.filter((id) => id !== item.id)
                          : [...old, item.id],
                      )
                    }
                    className="size-5 accent-emerald-800"
                  />
                  <span className="relative size-14 shrink-0">
                    <Image
                      src={publicAsset(item.image)}
                      alt=""
                      fill
                      sizes="56px"
                      className="object-contain"
                    />
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-medium">
                      {item.name}
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      {item.owner}’s closet · {item.weight} g
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-7 flex gap-4">
            <button
              onClick={() =>
                onCreate(
                  available.filter((item) => items.includes(item.id)),
                  friends,
                )
              }
              disabled={!items.length}
              className="primary-button"
            >
              Create trip with {items.length} item
              {items.length === 1 ? "" : "s"}
            </button>
            <button
              onClick={() => setStep("friends")}
              className="text-sm text-neutral-500"
            >
              Change friends
            </button>
          </div>
        </>
      )}
    </section>
  );
}
