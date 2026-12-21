"use client";

import { useEffect } from "react";
import { getCachedProfile } from "@/lib/auth";
import { createClinicBackup } from "@/lib/storage";
import {
  restoreJsonPermission,
  updatePersistentJsonFile,
} from "@/lib/json-persistent";

export default function PersistentJsonAutoSync() {
  useEffect(() => {
    let active = true;
    let running = false;
    let pending = false;

    const processPendingBackup = async () => {
      if (running) return;
      running = true;
      try {
        while (pending && active) {
          pending = false;
          const profile = getCachedProfile();
          if (!profile?.clinicId || !profile.id) continue;

          const permission = await restoreJsonPermission(
            profile.clinicId,
            profile.id,
          );
          if (permission !== "granted" || !active) continue;

          const backup = await createClinicBackup(profile.clinicId);
          const currentProfile = getCachedProfile();
          if (
            !active ||
            currentProfile?.clinicId !== profile.clinicId ||
            currentProfile.id !== profile.id
          ) {
            continue;
          }
          await updatePersistentJsonFile(
            backup.content,
            profile.clinicId,
            profile.id,
          );
        }
      } catch (error) {
        console.error("Unable to update the persistent JSON backup.", error);
      } finally {
        running = false;
        if (pending && active) void processPendingBackup();
      }
    };

    const requestBackup = () => {
      pending = true;
      void processPendingBackup();
    };

    window.addEventListener("clinic-data-updated", requestBackup);
    window.addEventListener("clinic-local-data-changed", requestBackup);
    window.addEventListener("clinic-profile-changed", requestBackup);
    requestBackup();

    return () => {
      active = false;
      window.removeEventListener("clinic-data-updated", requestBackup);
      window.removeEventListener("clinic-local-data-changed", requestBackup);
      window.removeEventListener("clinic-profile-changed", requestBackup);
    };
  }, []);

  return null;
}
