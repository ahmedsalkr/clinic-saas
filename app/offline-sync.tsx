"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  getPendingChangesCount,
  syncClinicData,
} from "@/lib/clinic-sync";
import { getCachedProfile } from "@/lib/auth";
import {
  getPendingClinicServicesCount,
  syncPendingClinicServices,
} from "@/lib/clinic-services";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { useTranslations } from "@/components/LanguageProvider";
import { useOnlineStatus } from "@/lib/use-online-status";
import { requestPersistentStorage } from "@/lib/storage";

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
const retryDelays = [1000, 2000, 4000, 8000, 16000, 30000] as const;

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

function isRetryableSyncError(error: unknown) {
  if (isRateLimitedError(error) || error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;

  const status = Reflect.get(error, "status");
  const name = Reflect.get(error, "name");
  return (
    name === "FetchError" ||
    (typeof status === "number" &&
      [408, 425].includes(status)) ||
    (typeof status === "number" && status >= 500)
  );
}

async function syncWithRateLimitRetry() {
  let retryIndex = 0;

  while (navigator.onLine) {
    try {
      const synced = await syncClinicData();
      const clinicId = localStorage.getItem("clinic:active-id");
      if (synced && clinicId) {
        await syncPendingClinicServices(clinicId);
      }
      return synced;
    } catch (error) {
      if (!isRetryableSyncError(error)) throw error;

      const delay =
        retryDelays[Math.min(retryIndex, retryDelays.length - 1)] ?? 30000;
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

export async function syncClinicNow() {
  if (typeof navigator === "undefined" || !navigator.onLine) return false;

  await runSync();
  if (!navigator.onLine || syncState.status === "error") return false;

  const profile = getCachedProfile();
  const clinicId =
    profile?.clinicId ?? localStorage.getItem("clinic:active-id");
  const pendingClinicServices = clinicId
    ? getPendingClinicServicesCount(clinicId)
    : 0;
  return getPendingChangesCount() === 0 && pendingClinicServices === 0;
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

function subscribeToPendingCount(listener: () => void) {
  window.addEventListener("clinic-sync-needed", listener);
  window.addEventListener("clinic-data-updated", listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener("clinic-sync-needed", listener);
    window.removeEventListener("clinic-data-updated", listener);
    window.removeEventListener("storage", listener);
  };
}

function getPendingCountSnapshot() {
  const profile = getCachedProfile();
  return (
    getPendingChangesCount() +
    (profile ? getPendingClinicServicesCount(profile.clinicId) : 0)
  );
}

function getPendingCountServerSnapshot() {
  return 0;
}

export function OfflineStatusBadge() {
  const isOnline = useOnlineStatus();
  const pendingCount = useSyncExternalStore(
    subscribeToPendingCount,
    getPendingCountSnapshot,
    getPendingCountServerSnapshot,
  );
  const t = useTranslations();

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
      <span
        className={`rounded-full px-3 py-1 font-semibold ${
          isOnline
            ? "bg-green-100 text-green-800"
            : "bg-orange-100 text-orange-900"
        }`}
      >
        {isOnline ? t("connection.online") : t("connection.offline")}
      </span>
      {!isOnline && (
        <span className="rounded-full bg-gray-100 px-3 py-1 font-semibold text-gray-700">
          {t("connection.offlineMode")}
        </span>
      )}
      {pendingCount > 0 && (
        <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-900">
          {t("sync.pendingChanges", { count: pendingCount })}
        </span>
      )}
    </div>
  );
}

export default function OfflineSync() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const t = useTranslations();

  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      updateSyncState("setup");
      return;
    }

    const handleSync = () => {
      void runSync();
    };
    let authSyncTimer: number | null = null;
    const supabase = getSupabaseClient();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        !session ||
        (event !== "INITIAL_SESSION" && event !== "SIGNED_IN")
      ) {
        return;
      }
      if (authSyncTimer !== null) {
        window.clearTimeout(authSyncTimer);
      }
      authSyncTimer = window.setTimeout(() => {
        authSyncTimer = null;
        handleSync();
      }, 0);
    });

    window.addEventListener("online", handleSync);
    window.addEventListener("clinic-sync-needed", handleSync);
    window.addEventListener("focus", handleSync);

    return () => {
      data.subscription.unsubscribe();
      if (authSyncTimer !== null) {
        window.clearTimeout(authSyncTimer);
      }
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
      className="fixed bottom-3 start-3 z-50 max-w-[calc(100vw-10rem)] rounded-lg bg-gray-900 px-4 py-2 text-sm text-white shadow-lg print:hidden"
    >
      {text}
    </div>
  );
}
