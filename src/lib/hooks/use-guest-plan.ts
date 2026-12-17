"use client";
import { useState, useSyncExternalStore } from "react";
import {
  createGuestPlan,
  parseGuestPlan,
  GuestPlanSchema,
  GUEST_STORAGE_KEY,
  type GuestPlan,
} from "@/lib/guest-plan";

type Snapshot = {
  plan: GuestPlan;
  saved: boolean;
  storageError: string;
  recovery: string;
};
function createStore() {
  let snapshot: Snapshot | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  const persist = () => {
    if (
      !snapshot ||
      snapshot.recovery ||
      !GuestPlanSchema.safeParse(snapshot.plan).success
    )
      return;
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(snapshot.plan));
      snapshot = { ...snapshot, saved: true, storageError: "" };
    } catch {
      snapshot = {
        ...snapshot,
        saved: false,
        storageError:
          "Browser storage is unavailable or full. Keep this tab open to keep your plan.",
      };
    }
  };
  const initialize = () => {
    if (snapshot) return;
    try {
      const value = localStorage.getItem(GUEST_STORAGE_KEY);
      if (value) {
        try {
          snapshot = {
            plan: parseGuestPlan(value),
            saved: true,
            storageError: "",
            recovery: "",
          };
        } catch {
          snapshot = {
            plan: createGuestPlan(),
            saved: false,
            storageError: "",
            recovery: value,
          };
        }
      } else {
        snapshot = {
          plan: createGuestPlan(),
          saved: false,
          storageError: "",
          recovery: "",
        };
        persist();
      }
    } catch {
      snapshot = {
        plan: createGuestPlan(),
        saved: false,
        storageError:
          "Browser storage is unavailable. Keep this tab open before leaving.",
        recovery: "",
      };
    }
  };
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      initialize();
      const sync = (event: StorageEvent) => {
        if (event.key !== GUEST_STORAGE_KEY || !event.newValue) return;
        try {
          snapshot = {
            plan: parseGuestPlan(event.newValue),
            saved: true,
            storageError: "",
            recovery: "",
          };
          emit();
        } catch {
          /* Keep this tab's valid plan. */
        }
      };
      window.addEventListener("storage", sync);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", sync);
      };
    },
    update: (
      next: GuestPlan | ((previous: GuestPlan | null) => GuestPlan | null),
    ) => {
      initialize();
      const plan =
        typeof next === "function" ? next(snapshot?.plan || null) : next;
      if (!snapshot || !plan) return;
      snapshot = { ...snapshot, plan, saved: false };
      persist();
      emit();
    },
    clearRecovery: () => {
      if (snapshot) {
        snapshot = { ...snapshot, recovery: "" };
        persist();
        emit();
      }
    },
  };
}
export function useGuestPlan() {
  const [store] = useState(createStore);
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  return {
    ...snapshot,
    setPlan: store.update,
    clearRecovery: store.clearRecovery,
  };
}
