"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createClinicBackup } from "@/lib/storage";
import {
  downloadJsonFile,
  getLinkedJsonFileName,
  pickAndSaveJsonFile,
  restoreJsonPermission,
  resumePermission,
  subscribePersistentJsonFileChanges,
  supportsPersistentJsonFiles,
  unlinkJsonFile,
  updatePersistentJsonFile,
  type JsonPermissionStatus,
} from "@/lib/json-persistent";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";
import { getLocalDateString } from "@/lib/utils";

interface PersistentJsonControlsProps {
  clinicId: string;
  userId: string;
}

const noSubscription = () => () => {};
const getSupportServerSnapshot = () => false;

export default function PersistentJsonControls({
  clinicId,
  userId,
}: PersistentJsonControlsProps) {
  const t = useTranslations();
  const { direction } = useLanguage();
  const isSupported = useSyncExternalStore(
    noSubscription,
    supportsPersistentJsonFiles,
    getSupportServerSnapshot,
  );
  const [linkedFileName, setLinkedFileName] = useState("");
  const [permissionStatus, setPermissionStatus] =
    useState<JsonPermissionStatus>("missing");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [needsRelink, setNeedsRelink] = useState(false);

  useEffect(() => {
    let active = true;
    const refreshFileName = () => {
      setLinkedFileName(getLinkedJsonFileName(clinicId, userId));
    };
    const unsubscribe = subscribePersistentJsonFileChanges((event) => {
      if (event.clinicId !== clinicId || event.userId !== userId) return;
      refreshFileName();
      if (event.status === "linked") {
        setPermissionStatus("granted");
        setNeedsRelink(false);
        setMessage(t("settings.backupJsonLinked"));
        setMessageIsError(false);
      } else if (event.status === "resumed") {
        setPermissionStatus("granted");
        setNeedsRelink(false);
        setMessage(t("settings.backupJsonResumed"));
        setMessageIsError(false);
      } else if (event.status === "unlinked") {
        setPermissionStatus("missing");
        setNeedsRelink(false);
        setMessage(t("settings.backupJsonUnlinked"));
        setMessageIsError(false);
      } else if (event.status === "updated") {
        setMessage(t("settings.backupJsonUpdated"));
        setMessageIsError(false);
      } else if (event.status === "permission-prompt") {
        setPermissionStatus("prompt");
      } else if (event.status === "permission-denied") {
        setPermissionStatus("denied");
      } else if (event.status === "error") {
        setMessage(t("settings.backupJsonFailed"));
        setMessageIsError(true);
      } else if (event.status === "missing") {
        setPermissionStatus("missing");
        setNeedsRelink(true);
        setMessage(t("settings.backupJsonMissingFile"));
        setMessageIsError(false);
      }
    });

    void restoreJsonPermission(clinicId, userId)
      .then((status) => {
        if (!active) return;
        setPermissionStatus(status);
        refreshFileName();
        if (status === "prompt") setMessage(t("settings.backupJsonPermissionNeeded"));
        if (status === "denied") setMessage(t("settings.backupJsonRelinkRequired"));
      })
      .catch((error: unknown) => {
        console.error("Unable to restore the persistent JSON backup.", error);
        if (active) {
          setMessage(t("settings.backupJsonFailed"));
          setMessageIsError(true);
        }
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [clinicId, t, userId]);

  const createBackupContent = async () => {
    const backup = await createClinicBackup(clinicId);
    return backup.content;
  };

  const linkFile = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      const result = await pickAndSaveJsonFile(
        createBackupContent,
        clinicId,
        userId,
        `clinic-backup-${getLocalDateString()}.json`,
      );
      setPermissionStatus(result.supported ? "granted" : "missing");
      setNeedsRelink(false);
      setLinkedFileName(
        result.supported ? getLinkedJsonFileName(clinicId, userId) : "",
      );
      setMessage(
        result.supported
          ? t("settings.backupJsonLinked")
          : t("settings.backupJsonUnsupported"),
      );
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        Reflect.get(error, "name") === "AbortError"
      ) {
        return;
      }
      console.error("Unable to link the persistent JSON backup.", error);
      setMessage(t("settings.backupJsonFailed"));
      setMessageIsError(true);
    }
  };

  const downloadFile = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      const content = await createBackupContent();
      downloadJsonFile(
        content,
        `clinic-backup-${getLocalDateString()}.json`,
      );
      setMessage(t("settings.backupJsonDownloaded"));
    } catch (error) {
      console.error("Unable to download the JSON backup.", error);
      setMessage(t("settings.backupJsonFailed"));
      setMessageIsError(true);
    }
  };

  const resumeSaving = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      const status = await resumePermission(clinicId, userId);
      setPermissionStatus(status);
      if (status === "granted") {
        setNeedsRelink(false);
        const content = await createBackupContent();
        await updatePersistentJsonFile(content, clinicId, userId);
        setMessage(t("settings.backupJsonResumed"));
      } else if (status === "missing") {
        setNeedsRelink(true);
        setMessage(t("settings.backupJsonMissingFile"));
      } else if (status === "denied") {
        setMessage(t("settings.backupJsonRelinkRequired"));
      } else {
        setMessage(t("settings.backupJsonPermissionNeeded"));
      }
    } catch (error) {
      console.error("Unable to resume the persistent JSON backup.", error);
      setMessage(t("settings.backupJsonFailed"));
      setMessageIsError(true);
    }
  };

  const unlinkFile = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      await unlinkJsonFile(clinicId, userId);
      setLinkedFileName("");
      setPermissionStatus("missing");
      setNeedsRelink(false);
    } catch (error) {
      console.error("Unable to unlink the persistent JSON backup.", error);
      setMessage(t("settings.backupJsonFailed"));
      setMessageIsError(true);
    }
  };

  const visibleMessage =
    message ||
    (permissionStatus === "prompt"
      ? t("settings.backupJsonPermissionNeeded")
      : permissionStatus === "denied"
        ? t("settings.backupJsonRelinkRequired")
        : !isSupported
          ? t("settings.backupJsonUnsupported")
          : "");

  return (
    <section
      dir={direction}
      className="space-y-3 rounded-xl border border-blue-200 bg-white p-6 shadow"
    >
      <div>
        <h2 className="text-xl font-bold">
          {t("settings.backupJsonTitle")}
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          {t("settings.backupJsonDescription")}
        </p>
        <p className="mt-1 text-sm font-semibold text-amber-800">
          {t("settings.backupJsonSecurityWarning")}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void linkFile()}
          className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white"
        >
          {t("settings.backupJsonLink")}
        </button>
        <button
          type="button"
          onClick={() => void downloadFile()}
          className="rounded-lg border border-blue-700 px-4 py-2 font-bold text-blue-700"
        >
          {t("settings.backupJsonDownload")}
        </button>
      </div>
      {needsRelink && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <span>{t("settings.backupJsonMissingFile")}</span>
          <button
            type="button"
            onClick={() => void linkFile()}
            className="rounded-lg bg-amber-800 px-4 py-2 font-bold text-white hover:bg-amber-900"
          >
            {t("settings.backupJsonRelink")}
          </button>
        </div>
      )}
      {linkedFileName && (
        <div
          className={`flex flex-wrap items-center gap-3 text-sm ${
            permissionStatus === "granted" ? "text-green-800" : "text-amber-800"
          }`}
        >
          <span role="status">
            {t("settings.backupJsonActiveFile", { name: linkedFileName })}
          </span>
          <button
            type="button"
            onClick={() => void unlinkFile()}
            className="font-semibold underline"
          >
            {t("settings.backupJsonUnlink")}
          </button>
        </div>
      )}
      {permissionStatus === "prompt" && (
        <button
          type="button"
          onClick={() => void resumeSaving()}
          className="rounded-lg border border-blue-700 px-4 py-2 font-bold text-blue-700"
        >
          {t("settings.backupJsonResume")}
        </button>
      )}
      {visibleMessage && (
        <p
          role={messageIsError ? "alert" : "status"}
          className={
            messageIsError ? "text-sm text-red-700" : "text-sm text-gray-700"
          }
        >
          {visibleMessage}
        </p>
      )}
    </section>
  );
}
