"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/components/LanguageProvider";
import { syncClinicNow } from "@/app/offline-sync";
import { useOnlineStatus } from "@/lib/use-online-status";

type ConnectionRecoveryStatus = "syncing" | "retrying";

const RELOAD_GUARD_KEY = "clinic:connection-reload-pending";
const retryDelays = [3000, 5000, 10000, 20000, 30000] as const;

function hasPendingReloadGuard() {
  try {
    return window.sessionStorage.getItem(RELOAD_GUARD_KEY) === "true";
  } catch (error) {
    console.error("Unable to read the connection reload guard.", error);
    return true;
  }
}

function setPendingReloadGuard() {
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, "true");
  } catch (error) {
    console.error("Unable to save the connection reload guard.", error);
  }
}

function clearPendingReloadGuard() {
  try {
    window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
  } catch (error) {
    console.error("Unable to clear the connection reload guard.", error);
  }
}

async function checkApplicationConnection() {
  await fetch(`${window.location.origin}/?__connection_check=${Date.now()}`, {
    method: "HEAD",
    cache: "no-store",
    credentials: "same-origin",
  });
}

export default function ConnectionWatcher() {
  const t = useTranslations();
  const isOnline = useOnlineStatus();
  const [status, setStatus] = useState<ConnectionRecoveryStatus | null>(null);

  useEffect(() => {
    let wasOffline = !navigator.onLine;
    let isRecovering = false;
    let retryIndex = 0;
    let retryTimer: number | null = null;
    let reloadTimer: number | null = null;
    let active = true;

    const cancelTimers = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (reloadTimer !== null) {
        window.clearTimeout(reloadTimer);
        reloadTimer = null;
      }
    };

    async function attemptRecovery() {
      if (!navigator.onLine || !active || isRecovering) return;
      isRecovering = true;
      setStatus("syncing");

      let isSynced = false;
      try {
        isSynced = await syncClinicNow();
      } catch (error) {
        console.error("Unable to sync clinic data after reconnecting.", error);
      }

      if (!active) {
        isRecovering = false;
        return;
      }
      if (!navigator.onLine) {
        isRecovering = false;
        setStatus(null);
        return;
      }

      if (isSynced) {
        try {
          await checkApplicationConnection();
        } catch (error) {
          console.error("The application is not reachable after reconnecting.", error);
          isSynced = false;
        }
      }

      isRecovering = false;
      if (!navigator.onLine) {
        setStatus(null);
        return;
      }
      if (!isSynced) {
        setStatus("retrying");
        scheduleRetry();
        return;
      }

      retryIndex = 0;
      if (document.readyState === "loading") {
        setStatus(null);
        return;
      }
      if (hasPendingReloadGuard()) {
        setStatus(null);
        return;
      }

      setPendingReloadGuard();
      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        if (active && navigator.onLine) {
          if (window.location.pathname === "/~offline") {
            window.location.replace("/");
          } else {
            window.location.reload();
          }
        } else {
          clearPendingReloadGuard();
        }
      }, 1000);
    }

    const scheduleRetry = () => {
      if (!navigator.onLine || !active || retryTimer !== null) return;
      const delay =
        retryDelays[Math.min(retryIndex, retryDelays.length - 1)] ?? 30000;
      retryIndex += 1;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        void attemptRecovery();
      }, delay);
    };

    const handleOffline = () => {
      wasOffline = true;
      cancelTimers();
      retryIndex = 0;
      clearPendingReloadGuard();
      setStatus(null);
    };

    const handleOnline = () => {
      if (!wasOffline) return;
      wasOffline = false;
      retryIndex = 0;
      void attemptRecovery();
    };

    if (
      navigator.onLine &&
      window.location.pathname === "/~offline" &&
      !hasPendingReloadGuard()
    ) {
      wasOffline = true;
      void attemptRecovery();
    }

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      active = false;
      cancelTimers();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const visibleStatus = isOnline ? status : "offline";
  if (!visibleStatus) return null;

  const message =
    visibleStatus === "offline"
      ? t("connection.recoveryOffline")
      : visibleStatus === "retrying"
        ? t("connection.recoveryRetry")
        : t("connection.recoveryOnline");

  return (
    <div
      dir="rtl"
      role="status"
      aria-live="polite"
      className="fixed bottom-16 left-3 z-[60] max-w-sm rounded-lg bg-gray-900 px-4 py-3 text-sm text-white shadow-lg"
    >
      {message}
    </div>
  );
}
