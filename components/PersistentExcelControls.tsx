"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  downloadExcelFile,
  getPersistentExcelFileName,
  isPersistentExcelFileActive,
  pickAndSaveExcelFile,
  subscribePersistentExcelFileChanges,
  supportsPersistentExcelFiles,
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

  useEffect(() => {
    const refreshLink = () => {
      setLinkedFileName(getPersistentExcelFileName(fileName, scopeKey));
    };
    refreshLink();

    return subscribePersistentExcelFileChanges((event) => {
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
      } else if (event.status === "linked") {
        setMessage(t("excel.linked"));
        setMessageIsError(false);
      }
    });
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
    unlinkPersistentExcelFile(fileName, scopeKey);
    setLinkedFileName("");
  };
  const visibleMessage =
    message || (!isSupported ? t("excel.unsupported") : "");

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
      {linkedFileName && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-green-800">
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
