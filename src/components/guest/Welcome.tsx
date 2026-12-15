import { publicAsset } from "@/lib/public-assets";
import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";

export function Welcome() {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#162b28] text-white">
      <Image
        src={publicAsset("/signinpicture.jpeg")}
        alt="Hiking in the mountains"
        fill
        priority
        sizes="100vw"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/30 to-black/10" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
      <div className="relative mx-auto flex min-h-dvh max-w-[1440px] flex-col px-6 sm:px-12 lg:px-16">
        <header className="flex h-24 items-center justify-between gap-6 border-b border-white/20">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 font-heading text-xl font-semibold tracking-tight"
          >
            <Image src="/logo-dark.svg" alt="" width={30} height={30} />
            GearPack
          </Link>
          <nav
            aria-label="Main navigation"
            className="flex items-center gap-6 text-sm"
          >
            <Link
              href="/marketplace"
              className="hidden text-white/85 hover:text-white sm:block"
            >
              Used gear
            </Link>
            <Link href="/login" className="text-white/85 hover:text-white">
              Sign in
            </Link>
          </nav>
        </header>
        <div className="grid flex-1 items-center gap-12 py-16 lg:grid-cols-[1.35fr_0.65fr] lg:gap-20">
          <div>
            <p className="mb-7 text-xs font-medium uppercase tracking-[0.2em] text-white/75">
              For the days outside
            </p>
            <h1 className="max-w-3xl font-[Georgia,serif] text-[clamp(3.4rem,7.3vw,7rem)] leading-[0.98] tracking-[-0.055em]">
              Less planning.
              <br />
              More getting out.
            </h1>
            <p className="mt-7 max-w-sm text-base leading-relaxed text-white/85 sm:text-lg">
              See your friends’ gear. Plan your next trip together.
            </p>
            <Link
              href="/try"
              className="mt-9 inline-flex items-center gap-8 rounded-md bg-[#e3edcf] px-6 py-4 text-sm font-semibold text-[#203a2a] transition-colors hover:bg-white"
            >
              Open GearPack
            </Link>
            <p className="mt-4 text-xs text-white/65">
              Jump into the demo. No signup.
            </p>
          </div>
          <Link
            href="/try"
            aria-label="Explore the Alpine trip demo"
            className="hidden overflow-hidden rounded-xl border border-white/20 bg-[#fafbf7] text-[#25332e] shadow-2xl lg:block"
          >
            <div className="border-b border-[#e4e8df] px-6 py-5">
              <div className="flex items-center justify-between text-xs text-neutral-500">
                <span>Your next trip</span>
                <span>Demo</span>
              </div>
              <h2 className="mt-3 font-heading text-2xl font-medium tracking-tight">
                Alpine weekend
              </h2>
              <p className="mt-1 text-sm text-neutral-500">
                Three friends. Two nights outside.
              </p>
            </div>
            <div className="px-6 py-5">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-medium">Who’s bringing what</span>
                <span className="text-xs text-neutral-500">2 of 3 covered</span>
              </div>
              {[
                { name: "Two-person tent", person: "Alex", packed: true },
                { name: "Camp stove", person: "Sam", packed: true },
                { name: "Water filter", person: "Claim it", packed: false },
              ].map((item) => (
                <div
                  key={item.name}
                  className="flex items-center gap-3 border-t border-[#e9ece5] py-3 text-sm"
                >
                  <span
                    className={`flex size-5 items-center justify-center rounded-full border ${item.packed ? "border-[#3b5b43] bg-[#3b5b43] text-white" : "border-neutral-300"}`}
                  >
                    {item.packed && <Check size={12} />}
                  </span>
                  <span className="flex-1">{item.name}</span>
                  <span
                    className={
                      item.packed
                        ? "text-neutral-500"
                        : "font-medium text-[#3b5b43]"
                    }
                  >
                    {item.person}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 border-t border-[#e4e8df] px-6 py-4 text-xs">
              <span className="flex size-7 items-center justify-center rounded-full bg-[#e3edcf] font-medium">
                S
              </span>
              <span className="text-neutral-600">Sam packed the stove.</span>
              <span className="ml-auto text-neutral-400">Just now</span>
            </div>
          </Link>
        </div>
        <footer className="flex items-center justify-between border-t border-white/20 py-6 text-xs text-white/60">
          <span>A little less logistics. A little more adventure.</span>
          <Link href="/marketplace" className="hover:text-white sm:hidden">
            Used gear
          </Link>
          <span className="hidden sm:block">Pack together. Go together.</span>
        </footer>
      </div>
    </main>
  );
}
