"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { deleteAccount } from "@/app/actions/user";
import { useTheme } from "next-themes";
import Link from "next/link";
import { toast } from "sonner";

export function SettingsView({ actorId }: { actorId?: string }) {
  return <SettingsSession key={actorId || "settings"} actorId={actorId} />;
}

function SettingsSession({ actorId }: { actorId?: string }) {
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const { theme, setTheme } = useTheme();
  const [isPending, startTransition] = useTransition();
  const deleting = useRef(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const handleDelete = () => {
    if (deleting.current) return;
    deleting.current = true;
    startTransition(async () => {
      try {
        const res = await deleteAccount(actorId);
        if (!mounted.current) return;
        if (res?.error) toast.error(res.error);
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "digest" in error &&
          typeof error.digest === "string" &&
          error.digest.startsWith("NEXT_REDIRECT")
        )
          throw error;
        if (!mounted.current) return;
        toast.error("Could not finish account deletion. Please try again.");
      } finally {
        deleting.current = false;
      }
    });
  };

  return (
    <div className="max-w-2xl mx-auto space-y-8 ">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold font-heading text-neutral-900 dark:text-neutral-100">
          Settings
        </h1>
        <p className="text-neutral-500 mt-2">
          Manage your appearance, profile, and account.
        </p>
      </div>

      <section className="surface p-6">
        <h2 className="font-heading text-lg font-semibold">Appearance</h2>
        <p className="mt-2 text-sm text-neutral-500">
          Choose a theme for GearPack.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          {["light", "dark", "system"].map((value) => (
            <button
              key={value}
              aria-pressed={theme === value}
              onClick={() => setTheme(value)}
              className={`secondary-button capitalize ${theme === value ? "border-emerald-500 text-emerald-700 dark:text-emerald-300" : ""}`}
            >
              {value}
            </button>
          ))}
        </div>
      </section>
      <section className="surface p-6">
        <h2 className="font-heading text-lg font-semibold">
          Profile & security
        </h2>
        <p className="mt-2 text-sm leading-6 text-neutral-500">
          Update your name, profile photo, and password.
        </p>
        <Link href="/dashboard/profile" className="secondary-button mt-5">
          Manage profile
        </Link>
      </section>

      {/* Danger Zone */}
      <div className="rounded-2xl border border-red-200 bg-red-50/50 p-6 dark:border-red-900/30 dark:bg-red-900/10">
        <h2 className="text-lg font-bold font-heading text-red-700 dark:text-red-400 mb-2 flex items-center gap-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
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
          Danger Zone
        </h2>
        <p className="text-red-600/80 dark:text-red-400/80 text-sm mb-6">
          Permanently delete your account and all of your content. This action
          cannot be undone.
        </p>

        {!showDeleteConfirm ? (
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-600 shadow-sm hover:bg-red-50 transition-colors dark:border-red-900/50 dark:bg-transparent dark:hover:bg-red-900/20"
          >
            Delete Account
          </button>
        ) : (
          <div className="rounded-xl bg-white p-4 border border-red-100 shadow-lg dark:bg-neutral-900 dark:border-red-900/30">
            <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
              Delete your account? Your gear, trips, and messages will be
              removed permanently.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  if (!deleting.current) setShowDeleteConfirm(false);
                }}
                disabled={isPending}
                className="rounded-lg bg-neutral-100 px-3 py-2 text-xs font-bold text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={isPending}
                className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isPending ? "Deleting..." : "Yes, Delete My Account"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
