"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  getPendingChangesCount,
  syncClinicData,
} from "@/lib/clinic-sync";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { useTranslations } from "@/components/LanguageProvider";

type SyncStatus =
  | "idle"
  | "offline"
  | "setup"
  | "syncing"
  | "synced"
  | "pending"
  | "rate-limited"
  | "error";

interface SyncState {
  status: SyncStatus;
  message: string;
}

let syncState: SyncState = { status: "idle", message: "" };
let syncInFlight: Promise<void> | null = null;
let syncRequestedWhileRunning = false;
const syncListeners = new Set<() => void>();
const offlineSnapshot: SyncState = { status: "offline", message: "" };
const idleSnapshot: SyncState = { status: "idle", message: "" };
const rateLimitRetryDelays = [2000, 4000, 8000] as const;

function getSnapshot() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return offlineSnapshot;
  }
  return syncState;
}

function getServerSnapshot(): SyncState {
  return idleSnapshot;
}

function updateSyncState(status: SyncStatus, message = "") {
  syncState = { status, message };
  syncListeners.forEach((listener) => listener());
}

function getSyncErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (!error || typeof error !== "object") return "Unknown synchronization error.";

  const message = Reflect.get(error, "message");
  if (typeof message === "string" && message) return message;

  const details = ["code", "details", "hint"]
    .map((key) => Reflect.get(error, key))
    .filter(
      (value): value is string =>
        typeof value === "string" && value.length > 0,
    );
  return details.length > 0
    ? details.join(" — ")
    : "Unknown synchronization error.";
}

function isRateLimitedError(error: unknown) {
  if (!error || typeof error !== "object") return false;

  const status = Reflect.get(error, "status");
  const statusCode = Reflect.get(error, "statusCode");
  const response = Reflect.get(error, "response");
  const responseStatus =
    response && typeof response === "object"
      ? Reflect.get(response, "status")
      : undefined;
  if (status === 429 || statusCode === 429 || responseStatus === 429) {
    return true;
  }

  const code = Reflect.get(error, "code");
  const message = Reflect.get(error, "message");
  return (
    (typeof code === "string" &&
      ["over_request_rate_limit", "rate_limit_exceeded"].includes(code)) ||
    (typeof message === "string" &&
      /rate[\s_-]?limit|too many requests|\b429\b/i.test(message))
  );
}

async function syncWithRateLimitRetry() {
  let retryIndex = 0;

  while (navigator.onLine) {
    try {
      return await syncClinicData();
    } catch (error) {
      if (!isRateLimitedError(error)) throw error;

      const delay =
        rateLimitRetryDelays[
          Math.min(retryIndex, rateLimitRetryDelays.length - 1)
        ] ?? 8000;
      retryIndex += 1;
      updateSyncState("rate-limited");
      await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
    }
  }

  updateSyncState("offline");
  return false;
}

function subscribe(listener: () => void) {
  syncListeners.add(listener);
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    syncListeners.delete(listener);
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

async function runSync() {
  if (typeof navigator === "undefined" || !navigator.onLine) {
    updateSyncState("offline");
    return;
  }
  if (!isSupabaseConfigured()) {
    updateSyncState("setup");
    return;
  }
  if (syncInFlight) {
    syncRequestedWhileRunning = true;
    return syncInFlight;
  }

  syncInFlight = (async () => {
    do {
      syncRequestedWhileRunning = false;
      updateSyncState("syncing");
      try {
        const synced = await syncWithRateLimitRetry();
        if (!synced) {
          updateSyncState("idle");
          continue;
        }

        const pendingCount = getPendingChangesCount();
        if (pendingCount === 0) {
          updateSyncState("synced");
        } else {
          updateSyncState("pending", String(pendingCount));
        }
      } catch (error) {
        const message = getSyncErrorMessage(error);
        console.error("Clinic data synchronization failed.", message, error);
        updateSyncState("error");
        syncRequestedWhileRunning = false;
      }
    } while (syncRequestedWhileRunning && navigator.onLine);
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export function syncClinicNow() {
  return runSync();
}

function getStatusText(
  state: SyncState,
  t: ReturnType<typeof useTranslations>,
) {
  switch (state.status) {
    case "offline":
      return t("sync.offline");
    case "setup":
      return t("sync.setup");
    case "syncing":
      return t("sync.syncing");
    case "synced":
      return t("sync.synced");
    case "pending":
      return t("sync.pendingChanges", { count: state.message });
    case "rate-limited":
      return t("sync.rateLimited");
    case "error":
      return t("sync.error");
    default:
      return "";
  }
}

export default function OfflineSync() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const t = useTranslations();

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      updateSyncState("setup");
      return;
    }

    const handleSync = () => {
      void runSync();
    };
    const supabase = getSupabaseClient();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        !session ||
        (event !== "INITIAL_SESSION" && event !== "SIGNED_IN")
      ) {
        return;
      }
      window.setTimeout(handleSync, 0);
    });

    window.addEventListener("online", handleSync);
    window.addEventListener("clinic-sync-needed", handleSync);
    window.addEventListener("focus", handleSync);

    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener("online", handleSync);
      window.removeEventListener("clinic-sync-needed", handleSync);
      window.removeEventListener("focus", handleSync);
    };
  }, []);

  const text = getStatusText(state, t);
  if (!text) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 z-50 max-w-sm rounded-lg bg-gray-900 px-4 py-2 text-sm text-white shadow-lg"
    >
      {text}
    </div>
  );
}
