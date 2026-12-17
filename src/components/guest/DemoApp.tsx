"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Backpack,
  Check,
  Compass,
  Map,
  MessageCircle,
  Plus,
  RotateCcw,
  Store,
  Users,
} from "lucide-react";
import { publicAsset } from "@/lib/public-assets";
import { DemoMarketplace } from "./DemoMarketplace";
import { closetGear, DemoClosets, DemoTripBuilder } from "./DemoClosets";
import { getDemoTripSnapshot, getServerDemoTripSnapshot, readDemoTrip, saveDemoTrip, subscribeDemoTrip } from "@/lib/demo-trip";
import { DemoDestination } from "./DemoDestination";

type View =
  | "Basecamp"
  | "Trips"
  | "Gear closet"
  | "Messages"
  | "Used gear"
  | "Friends";
type Item = {
  id: string;
  name: string;
  carrier: string;
  packed: boolean;
  weight: number;
  image: string;
  owner?: string;
};
const sampleGear: Item[] = [
  {
    id: "tent",
    name: "Two-person tent",
    carrier: "Alex",
    packed: true,
    weight: 1800,
    image: "/categories/tent.webp",
  },
  {
    id: "stove",
    name: "Camp stove",
    carrier: "Sam",
    packed: true,
    weight: 350,
    image: "/categories/stove.webp",
  },
  {
    id: "filter",
    name: "Water filter",
    carrier: "",
    packed: false,
    weight: 65,
    image: "/categories/filter.jfif",
  },
  {
    id: "sleep",
    name: "Sleeping bag",
    carrier: "You",
    packed: false,
    weight: 850,
    image: "/categories/sleepingbag.webp",
  },
];
const views = [
  { name: "Basecamp", icon: Compass },
  { name: "Friends", icon: Users },
  { name: "Trips", icon: Map },
  { name: "Gear closet", icon: Backpack },
  { name: "Messages", icon: MessageCircle },
  { name: "Used gear", icon: Store },
] as const;
const trips = [
  {
    id: "algonquin",
    name: "Alpine weekend",
    location: "Canadian Rockies",
    date: "Jun 12–14",
    image: "/header2.jpg",
    crew: "Alex, Sam & you",
  },
  {
    id: "bruce",
    name: "A day on the Bruce Trail",
    location: "Niagara Escarpment",
    date: "Jun 27",
    image: "/header4.jpg",
    crew: "Sam & you",
  },
];
const initialActivity = [
  { person: "Sam", text: "packed the camp stove.", time: "12 min ago" },
  { person: "Alex", text: "is bringing the tent.", time: "38 min ago" },
  {
    person: "Sam",
    text: "added a weekend in the mountains.",
    time: "Yesterday",
  },
];
type DemoMessage = { person: string; text: string };
const initialCrewMessages: Record<string, DemoMessage[]> = {
  algonquin: [{ person: "Sam", text: "I’ve got the stove and fuel. Who can bring a water filter?" }],
};
function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${name === "Sam" ? "bg-[#e9dfd0] text-[#795e3a]" : name === "You" ? "bg-[#dfe8da] text-[#3e573c]" : "bg-[#dfe6eb] text-[#4e6576]"}`}
    >
      {name[0]}
    </span>
  );
}

function DemoNav({
  mobile = false,
  view,
  setSection,
}: {
  mobile?: boolean;
  view: View;
  setSection: (name: View) => void;
}) {
  return (
    <nav
      aria-label={mobile ? "Mobile demo navigation" : "Demo navigation"}
      className={mobile ? "flex justify-around" : "space-y-1"}
    >
      {views.map(({ name, icon: Icon }) => (
        <button
          key={name}
          onClick={() => setSection(name)}
          aria-current={view === name ? "page" : undefined}
          className={
            mobile
              ? `flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-[10px] ${view === name ? "text-emerald-800 dark:text-emerald-400" : "text-neutral-500"}`
              : `flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm ${view === name ? "bg-[#e8ede4] font-medium text-[#294332] dark:bg-emerald-950 dark:text-emerald-300" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"}`
          }
        >
          <Icon size={18} />
          {name}
        </button>
      ))}
    </nav>
  );
}

export function DemoApp({
  initialView = "Basecamp",
  resumeTrip = false,
}: { initialView?: View; resumeTrip?: boolean } = {}) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [selectedTrip, setSelected] = useState<string | null>(resumeTrip ? "custom" : null);
  const [gear, setGear] = useState(sampleGear);
  const [building, setBuilding] = useState(false);
  const [builderFriends, setBuilderFriends] = useState<string[]>([]);
  const [closetFriend, setClosetFriend] = useState<string | null>(null);
  const rawTrip = useSyncExternalStore(subscribeDemoTrip, getDemoTripSnapshot, getServerDemoTripSnapshot);
  const storedTrip = useMemo(() => readDemoTrip(rawTrip), [rawTrip]);
  const customFriends = storedTrip?.friends ?? [];
  const customGear: Item[] = (storedTrip?.items ?? []).flatMap(item => {
    const owned = closetGear.find(gear => gear.id === item.id && customFriends.includes(gear.owner as "Alex" | "Sam"));
    return owned ? [{ ...owned, carrier: item.carrier, packed: item.packed }] : [];
  });
  const selected = selectedTrip === "custom" && !customGear.length ? null : selectedTrip;
  const setCustomGear = (update: Item[] | ((items: Item[]) => Item[])) => {
    const items = typeof update === "function" ? update(customGear) : update;
    if (!items.length) { saveDemoTrip(null); return; }
    saveDemoTrip({ ...storedTrip, friends: customFriends, items });
  };
  const activeGear = selected === "custom" ? customGear : gear;
  const beginTrip = (friends: string[] = []) => {
    setBuilderFriends(friends);
    setBuilding(true);
    setView("Trips");
    setSelected(null);
  };
  const openCloset = (name: string) => {
    setClosetFriend(name);
    setBuilding(false);
    setView("Friends");
    setSelected(null);
  };
  const [activity, setActivity] = useState(initialActivity);
  const [messages, setMessages] = useState(initialCrewMessages);
  const [crewChatTripId, setCrewChatTripId] = useState(resumeTrip ? "custom" : "algonquin");
  const [chatContext, setChatContext] = useState("crew");
  const [sellerName, setSellerName] = useState("Seller");
  const [sellerItem, setSellerItem] = useState("");
  const [sellerChats, setSellerChats] = useState<Record<string, DemoMessage[]>>({});
  const [demoVersion, setDemoVersion] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const openTrip = (id = "algonquin") => {
    setSelected(id);
    setCrewChatTripId(id);
    setView("Trips");
    setNotice("");
  };
  const announce = (text: string) => {
    setActivity((previous) =>
      [{ person: "You", text, time: "Just now" }, ...previous].slice(0, 8),
    );
    setNotice(`You ${text}`);
  };
  const claim = (item: Item) => {
    const carrier = item.carrier === "You" ? "" : "You";
    (selected === "custom" ? setCustomGear : setGear)((previous) =>
      previous.map((entry) =>
        entry.id === item.id
          ? { ...entry, carrier, packed: false }
          : entry,
      ),
    );
    announce(
      `${carrier ? "claimed" : "released"} the ${item.name.toLowerCase()}.`,
    );
  };
  const pack = (item: Item) => {
    (selected === "custom" ? setCustomGear : setGear)((previous) =>
      previous.map((entry) =>
        entry.id === item.id ? { ...entry, packed: !entry.packed } : entry,
      ),
    );
    announce(
      `${item.packed ? "unpacked" : "packed"} the ${item.name.toLowerCase()}.`,
    );
  };
  const customTrip = {
    id: "custom",
    name: storedTrip?.destination?.name || "Weekend with the crew",
    location: storedTrip?.destination?.location || customFriends.join(", "),
    date: "Dates to decide",
    image: "/header4.jpg",
    crew: [...customFriends, "you"].join(", "),
  };
  const currentTrip =
    selected === "custom"
      ? customTrip
      : trips.find((trip) => trip.id === selected) || trips[0];
  const chatTrip = crewChatTripId === "custom" && customGear.length
    ? customTrip
    : trips.find(trip => trip.id === crewChatTripId) || trips[0];
  const chatCrew = chatTrip.id === "custom" ? customFriends : chatTrip.id === "bruce" ? ["Sam"] : ["Sam", "Alex"];
  const sellerKey = JSON.stringify([sellerName, sellerItem]);
  const conversationKey = chatContext === "crew" ? `crew:${chatTrip.id}` : `seller:${sellerKey}`;
  const draft = drafts[conversationKey] || "";
  const setDraft = (text: string) => setDrafts(previous => ({ ...previous, [conversationKey]: text }));
  const currentMessages = chatContext === "crew" ? messages[chatTrip.id] || [] : sellerChats[sellerKey] || [];
  const packed = activeGear.filter((item) => item.packed).length;
  const weight = activeGear
    .filter((item) => item.carrier === "You")
    .reduce((total, item) => total + item.weight, 0);
  const setSection = (name: View) => {
    setBuilding(false);
    setView(name);
    if (name === "Messages") {
      setChatContext("crew");
      if (selected) setCrewChatTripId(selected);
    }
    setSelected(null);
    setNotice("");
  };
  const reset = () => {
    setBuilding(false);
    setCustomGear([]);
    setGear(sampleGear);
    setDemoVersion((previous) => previous + 1);
    setSellerChats({});
    setActivity(initialActivity);
    setMessages(initialCrewMessages);
    setCrewChatTripId("algonquin");
    setDrafts({});
    setSection("Basecamp");
  };

  return (
    <div className="flex min-h-dvh bg-[#fafbf8] text-neutral-800 dark:bg-neutral-950 dark:text-neutral-200 md:h-dvh md:overflow-hidden">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-neutral-200/80 bg-[#f4f6f0] p-5 dark:border-neutral-800 dark:bg-neutral-900 md:flex">
        <button
          onClick={() => setSection("Basecamp")}
          className="mb-12 mt-1 flex items-center gap-2.5 font-heading text-xl font-semibold"
        >
          <Image
            src="/logo-light.svg"
            alt=""
            width={28}
            height={28}
            className="dark:hidden"
          />
          <Image
            src="/logo-dark.svg"
            alt=""
            width={28}
            height={28}
            className="hidden dark:block"
          />
          GearPack
        </button>
        <DemoNav view={view} setSection={setSection} />
        <div className="mt-auto border-t border-neutral-200 pt-5 dark:border-neutral-800">
          <button
            onClick={reset}
            className="flex items-center gap-2 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
          >
            <RotateCcw size={13} />
            Reset demo
          </button>
          <button
            onClick={() => beginTrip()}
            className="mt-5 flex items-center justify-between text-sm font-medium text-[#36523b] dark:text-emerald-400"
          >
            Plan a trip
            <Plus size={16} />
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/80 bg-white px-5 dark:border-neutral-800 dark:bg-neutral-900 lg:px-9">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <button
              onClick={() => setSection("Basecamp")}
              className="font-heading text-lg font-semibold md:hidden"
            >
              GearPack
            </button>
            <span className="rounded border border-neutral-200 px-2 py-0.5 text-[11px] text-neutral-500 dark:border-neutral-700">
              Demo
            </span>
            <span className="hidden text-neutral-400 md:inline">/</span>
            <span className="hidden md:inline">{view}</span>
          </div>
          <Link
            href={customGear.length ? "/login?next=%2Fdashboard%2Ftrips%2Fimport&demo=trip" : "/login"}
            className="text-sm font-medium text-[#36523b] dark:text-emerald-400"
          >
            Sign in
          </Link>
        </header>
        <main className="flex-1 overflow-y-auto px-5 pb-24 pt-7 md:pb-10 lg:px-9 lg:pt-9">
          <div className="mx-auto max-w-6xl">
            <div className="mb-7 flex items-center justify-between gap-4">
              <div>
                <p className="mb-1 text-xs text-neutral-500">
                  {selected ? currentTrip.location : "Demo crew"}
                </p>
                <h1 className="font-heading text-3xl font-medium tracking-tight">
                  {building
                    ? "Plan a trip"
                    : selected
                      ? currentTrip.name
                      : view === "Basecamp"
                        ? "See you outside."
                        : view === "Friends"
                          ? "Friends’ closets"
                          : view}
                </h1>
              </div>
              <button
                onClick={() => beginTrip()}
                className="secondary-button whitespace-nowrap"
              >
                <Plus size={16} />
                <span className="hidden sm:inline">New trip</span>
                <span className="sm:hidden">Trip</span>
              </button>
            </div>
            <p role="status" aria-live="polite" className="sr-only">
              {notice}
            </p>
            {view === "Basecamp" && (
              <div className="grid gap-8 xl:grid-cols-[1fr_280px]">
                <div>
                  <section className="mb-7">
                    <h2 className="mb-3 text-sm font-medium">
                      Your friends’ closets
                    </h2>
                    <div className="grid grid-cols-2 gap-3">
                      {["Alex", "Sam"].map((name) => (
                        <button
                          key={name}
                          aria-label={`Open ${name}'s closet`}
                          onClick={() => openCloset(name)}
                          className="flex items-center gap-3 rounded-md border border-neutral-200 bg-white p-4 text-left dark:border-neutral-800 dark:bg-neutral-900"
                        >
                          <Avatar name={name} />
                          <span>
                            <span className="block text-sm font-medium">
                              {name}
                            </span>
                            <span className="mt-1 block text-xs text-neutral-500">
                              3 items
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                  <div className="mb-5 flex items-center gap-3 xl:hidden">
                    <Avatar name={activity[0].person} />
                    <p className="min-w-0 text-sm">
                      <span className="font-medium">{activity[0].person}</span>{" "}
                      {activity[0].text}
                    </p>
                  </div>
                  <button
                    onClick={() => openTrip()}
                    aria-label="Open Alpine weekend"
                    className="group relative block h-[240px] w-full overflow-hidden rounded-lg bg-neutral-800 text-left text-white sm:h-[360px]"
                  >
                    <Image
                      src={publicAsset("/header2.jpg")}
                      alt="Mountains and an open trail"
                      fill
                      priority
                      sizes="(min-width:1280px) 60vw, 100vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/10" />
                    <div className="absolute inset-x-6 top-6 flex items-center justify-between text-xs text-white/85">
                      <span className="rounded bg-black/20 px-2.5 py-1.5">
                        Next up · {trips[0].date}
                      </span>
                      <span>3 people</span>
                    </div>
                    <div className="absolute inset-x-6 bottom-6">
                      <h2 className="font-[Georgia,serif] text-4xl tracking-tight sm:text-5xl">
                        Alpine weekend
                      </h2>
                      <div className="mt-4 flex items-center justify-between">
                        <span className="text-sm text-white/85">
                          Canadian Rockies
                        </span>
                        <span className="flex items-center gap-2 text-sm">
                          Open trip
                        </span>
                      </div>
                    </div>
                  </button>
                  <div className="mt-6 flex items-center justify-between gap-4 border-b border-neutral-200 pb-4 dark:border-neutral-800">
                    <div>
                      <p className="text-sm font-medium">Shared kit</p>
                      <p className="mt-1 text-sm text-neutral-500">
                        {gear.find((item) => item.id === "filter")?.carrier
                          ? "The shared kit is covered."
                          : "Who’s bringing the water filter?"}
                      </p>
                    </div>
                    {!gear.find((item) => item.id === "filter")?.carrier ? (
                      <button
                        onClick={() =>
                          claim(gear.find((item) => item.id === "filter")!)
                        }
                        className="primary-button whitespace-nowrap"
                      >
                        I’ll bring it
                      </button>
                    ) : (
                      <span className="flex shrink-0 items-center gap-2 text-sm text-emerald-700">
                        <Check size={16} />
                        You’ve got it
                      </span>
                    )}
                  </div>
                  <div className="mt-7 flex items-center justify-between">
                    <h2 className="text-sm font-medium">
                      Also on the calendar
                    </h2>
                    <button
                      onClick={() => setSection("Trips")}
                      className="text-xs text-neutral-500 hover:text-emerald-700"
                    >
                      All trips
                    </button>
                  </div>
                  <button
                    onClick={() => openTrip("bruce")}
                    className="mt-3 flex w-full items-center gap-4 rounded-md py-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  >
                    <span className="relative size-14 shrink-0 overflow-hidden rounded-md">
                      <Image
                        src={publicAsset("/header4.jpg")}
                        alt=""
                        fill
                        sizes="56px"
                        className="object-cover"
                      />
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-medium">
                        A day on the Bruce Trail
                      </span>
                      <span className="mt-1 block text-xs text-neutral-500">
                        Jun 27 · Sam & you
                      </span>
                    </span>
                  </button>
                </div>
                <aside>
                  <div className="mb-5 flex items-center justify-between">
                    <h2 className="text-sm font-medium">Crew activity</h2>
                    <span className="text-[11px] text-neutral-400">Sample</span>
                  </div>
                  <ul className="space-y-6">
                    {activity.map((item, index) => (
                      <li
                        key={`${item.person}-${item.text}-${index}`}
                        className="flex gap-3"
                      >
                        <Avatar name={item.person} />
                        <div>
                          <p className="text-sm leading-6">
                            <span className="font-medium">{item.person}</span>{" "}
                            {item.text}
                          </p>
                          <p className="mt-1 text-xs text-neutral-400">
                            {item.time}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={() => setSection("Messages")}
                    className="mt-7 flex w-full items-center justify-between border-t border-neutral-200 pt-5 text-sm text-[#36523b] dark:border-neutral-800 dark:text-emerald-400"
                  >
                    Open crew chat
                    <MessageCircle size={16} />
                  </button>
                </aside>
              </div>
            )}
            {view === "Trips" && !selected && !building && (
              <div className="grid gap-6 sm:grid-cols-2">
                {[...(customGear.length ? [customTrip] : []), ...trips].map(
                  (trip) => (
                    <button
                      key={trip.id}
                      onClick={() => openTrip(trip.id)}
                      className="group text-left"
                    >
                      <span className="relative block h-56 overflow-hidden rounded-lg">
                        <Image
                          src={publicAsset(trip.image)}
                          alt=""
                          fill
                          sizes="(min-width:768px) 40vw, 100vw"
                          className="object-cover transition-transform group-hover:scale-[1.02]"
                        />
                      </span>
                      <span className="mt-4 flex items-center justify-between gap-3">
                        <span className="font-heading text-xl font-medium">
                          {trip.name}
                        </span>
                      </span>
                      <span className="mt-2 block text-sm text-neutral-500">
                        {trip.date} · {trip.crew}
                      </span>
                    </button>
                  ),
                )}
              </div>
            )}
            {view === "Trips" && selected && !building && (
              <>
                <button
                  onClick={() => setSection("Trips")}
                  className="mb-5 flex items-center gap-2 text-xs text-neutral-500"
                >
                  All trips
                </button>
                <div className="grid gap-8 lg:grid-cols-[1fr_270px]">
                  <section>
                    <div className="relative mb-7 h-44 overflow-hidden rounded-lg">
                      <Image
                        src={publicAsset(currentTrip.image)}
                        alt=""
                        fill
                        sizes="70vw"
                        className="object-cover"
                      />
                    </div>
                    <div className="mb-2 flex items-center justify-between">
                      <h2 className="text-base font-medium">Packing list</h2>
                      <span className="text-xs text-neutral-500">
                        {selected !== "bruce"
                          ? `${packed} of ${activeGear.length} packed`
                          : "Day hike"}
                      </span>
                    </div>
                    {selected !== "bruce" ? (
                      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {activeGear.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center gap-3 py-4"
                          >
                            <input
                              type="checkbox"
                              aria-label={`Packed ${item.name}`}
                              checked={item.packed}
                              disabled={!item.carrier}
                              title={!item.carrier ? "Choose who carries this item before packing it" : undefined}
                              onChange={() => pack(item)}
                              className="size-5 shrink-0 accent-[#3b5b43]"
                            />
                            <span className="min-w-0 flex-1">
                              <span
                                className={`block text-sm ${item.packed ? "text-neutral-500 line-through" : "font-medium"}`}
                              >
                                {item.name}
                              </span>
                              <span className="mt-1 block text-xs text-neutral-400">
                                {item.weight} g
                                {item.owner ? ` · ${item.owner}’s closet` : ""}
                              </span>
                            </span>
                            {item.carrier === "You" || !item.carrier ? (
                              <button
                                aria-label={
                                  item.carrier
                                    ? `Release ${item.name}`
                                    : `Claim ${item.name}`
                                }
                                onClick={() => claim(item)}
                                className="px-2 py-2 text-xs font-medium text-[#36523b] dark:text-emerald-400"
                              >
                                {item.carrier === "You"
                                  ? "You · release"
                                  : "I’ll bring it"}
                              </button>
                            ) : (
                              <button
                                aria-label={`Carry ${item.name}`}
                                onClick={() => claim(item)}
                                className="px-2 py-2 text-xs text-[#36523b] dark:text-emerald-400"
                              >
                                {item.carrier} · take
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="border-t border-neutral-200 py-6 text-sm text-neutral-500">
                        Water, a light layer, and a good pair of shoes.
                      </p>
                    )}
                  </section>
                  <aside>
                    {selected === "custom" && storedTrip && <DemoDestination
                      destination={storedTrip.destination}
                      onSelect={destination => saveDemoTrip({ ...storedTrip, destination })}
                    />}
                    {selected === "custom" && (
                      <div className="mb-6 border-b border-neutral-200 pb-6 dark:border-neutral-800">
                        <p className="mb-3 text-sm">Your demo trip is ready. Plan with your real friends next.</p>
                        <Link href="/login?view=signup&next=%2Fdashboard%2Ftrips%2Fimport&demo=trip" className="primary-button">Create account</Link>
                        <p className="mt-3 text-xs text-neutral-500">Keep exploring here. This demo stays in this tab.</p>
                      </div>
                    )}
                    <div className="mb-6 border-b border-neutral-200 pb-6 dark:border-neutral-800">
                      <h2 className="mb-4 text-sm font-medium">The crew</h2>
                      {(selected !== "bruce"
                        ? selected === "custom"
                          ? [...customFriends, "You"]
                          : ["Alex", "Sam", "You"]
                        : ["Sam", "You"]
                      ).map((name) => (
                        <div
                          key={name}
                          className="mb-3 flex items-center gap-3"
                        >
                          <Avatar name={name} />
                          <span className="text-sm">{name}</span>
                        </div>
                      ))}
                      <Link
                        href={selected === "custom" ? "/login?view=signup&next=%2Fdashboard%2Ftrips%2Fimport&demo=trip" : "/login?view=signup&next=%2Fdashboard%2Ftrips"}
                        className="mt-3 inline-block text-xs text-emerald-700 dark:text-emerald-400"
                      >
                        Invite your crew
                      </Link>
                    </div>
                    {selected !== "bruce" && (
                      <>
                        <h2 className="text-sm font-medium">Your share</h2>
                        <p className="mt-3 font-heading text-3xl font-medium">
                          {(weight / 1000).toFixed(2)}{" "}
                          <span className="text-sm text-neutral-500">kg</span>
                        </p>
                        <p className="mt-2 text-xs text-neutral-500">
                          Listed gear you’re carrying
                        </p>
                      </>
                    )}
                    <button
                      onClick={() => setSection("Messages")}
                      className="mt-7 flex items-center gap-2 text-sm text-[#36523b] dark:text-emerald-400"
                    >
                      <MessageCircle size={16} />
                      Crew chat
                    </button>
                  </aside>
                </div>
              </>
            )}
            {view === "Gear closet" && (
              <>
                <p className="mb-6 text-sm text-neutral-500">
                  Sample gear · {sampleGear.length} items
                </p>
                <div className="grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-4">
                  {sampleGear.map((item) => (
                    <div key={item.id}>
                      <div className="relative aspect-square rounded-lg bg-white dark:bg-neutral-900">
                        <Image
                          src={publicAsset(item.image)}
                          alt={item.name}
                          fill
                          sizes="(min-width:1024px) 20vw, 45vw"
                          className="object-contain p-6"
                        />
                      </div>
                      <h2 className="mt-4 text-sm font-medium">{item.name}</h2>
                      <p className="mt-1 text-xs text-neutral-500">
                        {item.weight} g
                        {item.owner ? ` · ${item.owner}’s closet` : ""}
                      </p>
                      <button
                        onClick={() => openTrip()}
                        className="mt-3 text-xs font-medium text-[#36523b] dark:text-emerald-400"
                      >
                        View in trip
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => setSection("Used gear")}
                  className="mt-10 inline-flex items-center gap-2 border-t border-neutral-200 pt-5 text-sm text-[#36523b] dark:border-neutral-800 dark:text-emerald-400"
                >
                  Find used gear
                </button>
              </>
            )}
            {view === "Friends" && (
              <DemoClosets
                key={closetFriend}
                initialFriend={closetFriend}
                onPlan={beginTrip}
              />
            )}
            {building && (
              <DemoTripBuilder
                initialFriends={builderFriends}
                onCancel={() => setBuilding(false)}
                onCreate={(items, friends) => {
                  saveDemoTrip({ friends, items: items.map(item => ({ id: item.id, carrier: item.owner, packed: false })) });
                  setBuilding(false);
                  setSelected("custom");
                  setCrewChatTripId("custom");
                  setView("Trips");
                  router.replace("/try?view=trips&trip=custom", { scroll: false });
                  announce("planned a trip using the crew’s gear.");
                }}
              />
            )}
            <div hidden={view !== "Used gear"}>
              <DemoMarketplace
                key={demoVersion}
                onChat={(seller, item) => {
                  setSellerName(seller);
                  setSellerItem(item);
                  setChatContext("seller");
                  setView("Messages");
                }}
              />
            </div>
            {view === "Messages" && (
              <div className="max-w-3xl">
                <div className="mb-7 flex items-center gap-3 border-b border-neutral-200 pb-5 dark:border-neutral-800">
                  <span className="flex -space-x-2">
                    {(chatContext === "crew" ? chatCrew : [sellerName]).map(name => <Avatar key={name} name={name} />)}
                  </span>
                  <div>
                    <h2 className="text-sm font-medium">
                      {chatContext === "crew" ? chatTrip.name : sellerName}
                    </h2>
                    <p className="mt-1 text-xs text-neutral-500">
                      {chatContext === "crew"
                        ? "Demo crew chat"
                        : `Demo seller · ${sellerItem}`}
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      chatContext === "crew" ? openTrip(chatTrip.id) : setView("Used gear")
                    }
                    className="ml-auto text-xs text-emerald-700 dark:text-emerald-400"
                  >
                    {chatContext === "crew" ? "Open trip" : "Open listing"}
                  </button>
                </div>
                {chatContext === "seller" && !currentMessages.length && (
                  <p className="mb-6 text-sm text-neutral-500">
                    Try a pickup message. Nothing is sent to a real seller.
                  </p>
                )}
                <ul className="space-y-6">
                  {currentMessages.map((message, index) => (
                    <li
                      key={index}
                      className={`flex gap-3 ${message.person === "You" ? "flex-row-reverse" : ""}`}
                    >
                      <Avatar name={message.person} />
                      <div
                        className={`max-w-[80%] rounded-lg px-4 py-3 ${message.person === "You" ? "bg-[#e8ede4] dark:bg-emerald-950" : "bg-white dark:bg-neutral-900"}`}
                      >
                        <p className="mb-1 text-xs text-neutral-500">
                          {message.person}
                        </p>
                        <p className="break-words text-sm leading-6">
                          {message.text}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
                <form
                  className="mt-8 flex items-end gap-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = draft.trim();
                    if (!text) return;
                    if (chatContext === "crew") setMessages(previous => ({
                      ...previous,
                      [chatTrip.id]: [...(previous[chatTrip.id] || []), { person: "You", text }],
                    }));
                    else setSellerChats(previous => ({ ...previous, [sellerKey]: [...(previous[sellerKey] || []), { person: "You", text }] }));
                    setDraft("");
                    if (chatContext === "crew")
                      announce("sent a message to the crew.");
                  }}
                >
                  <label className="flex-1">
                    <span className="sr-only">
                      {chatContext === "crew"
                        ? "Message the crew"
                        : "Message the seller"}
                    </span>
                    <textarea
                      aria-label={
                        chatContext === "crew"
                          ? "Message the crew"
                          : "Message the seller"
                      }
                      value={draft}
                      maxLength={2000}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder={
                        chatContext === "crew"
                          ? "Message the crew…"
                          : "Ask about pickup…"
                      }
                      rows={2}
                      className="field h-auto resize-none py-3"
                    />
                  </label>
                  <button disabled={!draft.trim()} className="primary-button">
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        </main>
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white pb-safe dark:border-neutral-800 dark:bg-neutral-900 md:hidden">
          <DemoNav mobile view={view} setSection={setSection} />
        </div>
      </div>
    </div>
  );
}
