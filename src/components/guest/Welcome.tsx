import { publicAsset } from "@/lib/public-assets";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function Welcome() {
  return (
    <main className="relative grid min-h-dvh bg-white text-neutral-900 lg:grid-cols-2">
      <div className="absolute inset-0 bg-neutral-900 lg:relative">
        <Image
          src={publicAsset("/signinpicture.jpeg")}
          alt="Hiking in the mountains"
          fill
          priority
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-black/35" />
      </div>
      <div className="relative flex min-h-dvh items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md rounded-2xl bg-white/95 p-7 shadow-xl sm:p-10 lg:bg-white lg:p-0 lg:shadow-none">
          <Link
            href="/"
            className="mb-10 inline-flex items-center gap-2 font-heading text-xl font-semibold"
          >
            <Image src="/logo-light.svg" alt="" width={32} height={32} />
            GearPack
          </Link>
          <h1 className="font-heading text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Know who’s bringing what.
          </h1>
          <p className="mt-5 text-base leading-7 text-neutral-600">
            Start a trip packing list, split the shared gear, and check it off
            as you pack.
          </p>
          <Link href="/try" className="primary-button mt-8 w-full py-3.5">
            Start packing
            <ArrowRight size={18} />
          </Link>
          <p className="mt-3 text-center text-sm text-neutral-500">
            No account needed. Saved in your browser.
          </p>
          <p className="mt-6 text-center text-sm">
            <Link
              href="/marketplace"
              className="text-emerald-700 hover:underline"
            >
              Browse used outdoor gear
            </Link>
          </p>
          <p className="mt-8 text-center text-sm text-neutral-500">
            Have an account?{" "}
            <Link href="/login" className="font-medium text-emerald-700">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
