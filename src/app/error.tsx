"use client";

import Link from "next/link";

export default function AppError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="surface mx-auto my-12 max-w-xl px-6 py-14 text-center">
      <h1 className="font-heading text-2xl font-semibold">Couldn’t load this page</h1>
      <p className="mt-3 text-sm text-neutral-500">Try again in a moment.</p>
      <div className="mt-7 flex justify-center gap-3">
        <button onClick={reset} className="primary-button">Try again</button>
        <Link href="/marketplace" className="secondary-button">Browse used gear</Link>
      </div>
    </div>
  );
}
