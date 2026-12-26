"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  downloadExcelFile,
  getPersistentExcelFileName,
  isPersistentExcelFileActive,
  pickAndSaveExcelFile,
  restorePersistentExcelFile,
  resumePersistentExcelFile,
  subscribePersistentExcelFileChanges,
  supportsPersistentExcelFiles,
  updatePersistentExcelFile,
  unlinkPersistentExcelFile,
} from "@/lib/excel-persistent";
import { useLanguage, useTranslations } from "@/components/LanguageProvider";

const noSubscription = () => () => {};
const getSupportSnapshot = () => supportsPersistentExcelFiles();
const getSupportServerSnapshot = () => false;

interface PersistentExcelControlsProps {
  data: readonly object[];
  fileName: string;
  scopeKey: string;
}

export default function PersistentExcelControls({
  data,
  fileName,
  scopeKey,
}: PersistentExcelControlsProps) {
  const t = useTranslations();
  const { direction } = useLanguage();
  const isSupported = useSyncExternalStore(
    noSubscription,
    getSupportSnapshot,
    getSupportServerSnapshot,
  );
  const [linkedFileName, setLinkedFileName] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [needsRelink, setNeedsRelink] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<
    "granted" | "prompt" | "denied" | "missing"
  >("missing");
  const latestData = useRef(data);

  useEffect(() => {
    latestData.current = data;
  }, [data]);

  useEffect(() => {
    let active = true;
    const refreshLink = () => {
      setLinkedFileName(getPersistentExcelFileName(fileName, scopeKey));
    };
    refreshLink();

    const unsubscribe = subscribePersistentExcelFileChanges((event) => {
      if (event.fileName !== fileName || event.scopeKey !== scopeKey) return;
      refreshLink();
      if (event.status === "updated") {
        setMessage(t("excel.autoUpdated"));
        setMessageIsError(false);
      } else if (event.status === "error") {
        setMessage(t("excel.autoUpdateFailed"));
        setMessageIsError(true);
      } else if (event.status === "unlinked") {
        setMessage(t("excel.unlinked"));
        setMessageIsError(false);
        setNeedsRelink(false);
      } else if (event.status === "missing") {
        setPermissionStatus("missing");
        setNeedsRelink(true);
        setMessage(t("excel.missingFile"));
        setMessageIsError(false);
      } else if (event.status === "linked") {
        setPermissionStatus("granted");
        setNeedsRelink(false);
        setMessage(t("excel.linked"));
        setMessageIsError(false);
      } else if (event.status === "resumed") {
        setPermissionStatus("granted");
        setNeedsRelink(false);
        setMessage(t("excel.resumed"));
        setMessageIsError(false);
      } else if (event.status === "permission-prompt") {
        setPermissionStatus("prompt");
      } else if (event.status === "permission-denied") {
        setPermissionStatus("denied");
      }
    });

    void restorePersistentExcelFile(fileName, scopeKey)
      .then(async (status) => {
        if (!active) return;
        setPermissionStatus(status);
        refreshLink();
        if (status === "prompt") {
          setMessage(t("excel.permissionNeeded"));
          setMessageIsError(false);
        }
        if (status === "denied") {
          setMessage(t("excel.relinkRequired"));
          setMessageIsError(false);
        }
        const currentData = latestData.current;
        if (status === "granted" && currentData.length > 0) {
          try {
            await updatePersistentExcelFile(currentData, fileName, scopeKey);
          } catch (error) {
            console.error("Unable to resume the persistent Excel file.", error);
            setMessage(t("excel.autoUpdateFailed"));
            setMessageIsError(true);
          }
        }
      })
      .catch((error: unknown) => {
        console.error("Unable to restore the persistent Excel file.", error);
        if (active) {
          setMessage(t("excel.saveFailed"));
          setMessageIsError(true);
        }
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [fileName, scopeKey, t]);

  const pickPersistentFile = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      const result = await pickAndSaveExcelFile(data, fileName, scopeKey);
      setLinkedFileName(
        isPersistentExcelFileActive(fileName, scopeKey)
          ? getPersistentExcelFileName(fileName, scopeKey)
          : "",
      );
      setMessage(
        result.supported ? t("excel.linked") : t("excel.unsupported"),
      );
      setPermissionStatus(result.supported ? "granted" : "missing");
      setNeedsRelink(false);
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        Reflect.get(error, "name") === "AbortError"
      ) {
        return;
      }
      console.error("Unable to link the persistent Excel file.", error);
      setMessage(t("excel.saveFailed"));
      setMessageIsError(true);
    }
  };

  const downloadFile = () => {
    setMessage("");
    setMessageIsError(false);
    try {
      downloadExcelFile(data, fileName);
      setMessage(t("excel.downloaded"));
    } catch (error) {
      console.error("Unable to download the Excel file.", error);
      setMessage(t("excel.saveFailed"));
      setMessageIsError(true);
    }
  };

  const unlinkFile = () => {
    void unlinkPersistentExcelFile(fileName, scopeKey)
      .then(() => {
        setLinkedFileName("");
        setPermissionStatus("missing");
        setNeedsRelink(false);
      })
      .catch((error: unknown) => {
        console.error("Unable to unlink the persistent Excel file.", error);
        setMessage(t("excel.saveFailed"));
        setMessageIsError(true);
      });
  };

  const resumeSaving = async () => {
    setMessage("");
    setMessageIsError(false);
    try {
      const status = await resumePersistentExcelFile(fileName, scopeKey);
      setPermissionStatus(status);
      if (status === "granted") {
        setNeedsRelink(false);
        if (data.length > 0) {
          await updatePersistentExcelFile(data, fileName, scopeKey);
        }
        setMessage(t("excel.resumed"));
      } else if (status === "missing") {
        setNeedsRelink(true);
        setMessage(t("excel.missingFile"));
      } else if (status === "denied") {
        setMessage(t("excel.relinkRequired"));
      } else {
        setMessage(t("excel.permissionNeeded"));
      }
    } catch (error) {
      console.error("Unable to resume the persistent Excel file.", error);
      setMessage(t("excel.saveFailed"));
      setMessageIsError(true);
    }
  };

  const visibleMessage =
    message ||
    (permissionStatus === "prompt"
      ? t("excel.permissionNeeded")
      : permissionStatus === "denied"
        ? t("excel.relinkRequired")
        : !isSupported
          ? t("excel.unsupported")
          : "");

  return (
    <section
      dir={direction}
      className="space-y-2 rounded-lg border border-gray-200 bg-white p-3 print:hidden"
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void pickPersistentFile()}
          className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-bold text-white hover:bg-blue-800"
        >
          {t("excel.linkButton")}
        </button>
        <button
          type="button"
          onClick={downloadFile}
          className="rounded-lg border border-blue-700 px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-50"
        >
          {t("excel.downloadButton")}
        </button>
      </div>
      {needsRelink && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <span>{t("excel.missingFile")}</span>
          <button
            type="button"
            onClick={() => void pickPersistentFile()}
            className="rounded-lg bg-amber-800 px-3 py-2 font-bold text-white hover:bg-amber-900"
          >
            {t("excel.relinkButton")}
          </button>
        </div>
      )}
      {linkedFileName && (
        <div
          className={`flex flex-wrap items-center gap-2 text-sm ${
            permissionStatus === "granted" ? "text-green-800" : "text-amber-800"
          }`}
        >
          <span role="status">
            {t("excel.activeFile", { name: linkedFileName })}
          </span>
          <button
            type="button"
            onClick={unlinkFile}
            className="font-semibold underline"
          >
            {t("excel.unlink")}
          </button>
        </div>
      )}
      {permissionStatus === "prompt" && (
        <button
          type="button"
          onClick={() => void resumeSaving()}
          className="rounded-lg border border-blue-700 px-3 py-2 text-sm font-bold text-blue-700 hover:bg-blue-50"
        >
          {t("excel.resumeButton")}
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
